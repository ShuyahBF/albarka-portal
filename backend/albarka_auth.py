"""Auth ALBARKA — email/password + OTP obligatoire + JWT."""
from __future__ import annotations

import logging
import os
import random
import secrets
from datetime import datetime, timedelta, timezone
from typing import List

import bcrypt
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt

from albarka_models import (
    AuthTokenResponse,
    LoginRequest,
    LoginResponse,
    OtpVerifyRequest,
    User,
)
from albarka_recaptcha import get_captcha_config, verify_recaptcha
from db import db

logger = logging.getLogger("albarka.auth")

SECRET_KEY = os.environ["JWT_SECRET_KEY"]
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 24 * 7  # 7 jours
OTP_EXPIRE_MINUTES = 10
# Lot 16 : un code de connexion saisi faux 5 fois est annulé (e-mail ou WhatsApp).
OTP_ESSAIS_MAX = 5

_security = HTTPBearer()

router = APIRouter(prefix="/auth", tags=["Authentification"])


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))


def generate_otp() -> str:
    return f"{random.randint(0, 999999):06d}"


def generate_session_token() -> str:
    return secrets.token_urlsafe(32)


def create_access_token(user_id: str, not_after: datetime = None) -> str:
    expire = datetime.now(timezone.utc) + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    # Accès temporaire : la session ne dure pas plus longtemps que le jeton
    if not_after is not None and not_after < expire:
        expire = not_after
    # iat (émis le) : permet d'invalider les sessions ouvertes avant une
    # réinitialisation du mot de passe (voir password_changed_at ci-dessous).
    payload = {"sub": user_id, "exp": expire, "iat": int(datetime.now(timezone.utc).timestamp())}
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


async def send_otp_email(to_email: str, full_name: str, code: str) -> bool:
    """Best-effort SMTP send; False when SMTP not configured (dev mode)."""
    smtp_host = os.environ.get("SMTP_HOST")
    smtp_user = os.environ.get("SMTP_USER")
    smtp_password = os.environ.get("SMTP_PASSWORD")
    if not (smtp_host and smtp_user and smtp_password):
        return False
    try:
        import smtplib
        from email.mime.multipart import MIMEMultipart
        from email.mime.text import MIMEText

        msg = MIMEMultipart("alternative")
        msg["Subject"] = "Votre code de connexion — Portail ALBARKA"
        msg["From"] = smtp_user
        msg["To"] = to_email
        msg.attach(MIMEText(
            f"Bonjour {full_name},\n\nVotre code de connexion est : {code}\n"
            f"Il est valable {OTP_EXPIRE_MINUTES} minutes.\n\nCabinet ALBARKA",
            "plain",
        ))
        with smtplib.SMTP(smtp_host, int(os.environ.get("SMTP_PORT", 587))) as server:
            server.starttls()
            server.login(smtp_user, smtp_password)
            server.send_message(msg)
        return True
    except Exception:
        logger.exception("Échec envoi OTP par email")
        return False


async def get_current_user(creds: HTTPAuthorizationCredentials = Depends(_security), request: Request = None) -> dict:
    try:
        payload = jwt.decode(creds.credentials, SECRET_KEY, algorithms=[ALGORITHM])
        user_id = payload.get("sub")
        if not user_id:
            raise HTTPException(status_code=401, detail="Token invalide")
    except JWTError:
        raise HTTPException(status_code=401, detail="Token invalide")
    # Lot 139 : aucun contexte avant d'avoir identifié la personne
    import albarka_suivi as suivi
    suivi.poser(None)
    methode = request.method if request is not None else "GET"
    chemin = request.url.path if request is not None else ""
    session_vue = acteur = None
    if payload.get("imp"):
        session_vue, acteur = await suivi.controler_session_vue(db, payload, methode, chemin)
    user = await db.users.find_one({"id": user_id}, {"_id": 0, "password_hash": 0})
    if not user:
        raise HTTPException(status_code=401, detail="Utilisateur introuvable")
    if not user.get("is_active", True):
        raise HTTPException(status_code=403, detail="Compte désactivé")
    if session_vue:
        # Le DG ou le super-admin voit et agit comme la personne : les règles de cette personne s'appliquent,
        # et les envois du super-admin restent redirigés vers ses contacts de test (lot 20)
        from albarka_envoi_test import marquer_acteur
        marquer_acteur(acteur)
        if user.get("contact_acces"):
            from albarka_fonctions_contacts import appliquer_acces_contact
            user = await appliquer_acces_contact(user, request)
        lecture_seule = session_vue.get("ro", True) and chemin not in suivi.SESSION
        contexte = await suivi.contexte_de(db, user, chemin, request.url.query if request is not None else "") or {}
        suivi.poser({**contexte, "lecture_seule": lecture_seule})
        user["vue_par"] = {"session_id": session_vue["id"], "acteur_nom": acteur.get("full_name"),
                           "ro": session_vue.get("ro", True), "expire_le": session_vue.get("expire_le"),
                           "cible_nom": session_vue.get("cible_nom")}
        return user
    # Mot de passe réinitialisé par le cabinet : les sessions ouvertes avant
    # (jeton émis plus tôt, ou ancien jeton sans date) ne sont plus valables.
    changed = user.get("password_changed_at")
    if changed:
        try:
            changed_ts = datetime.fromisoformat(changed).timestamp()
        except ValueError:
            changed_ts = None
        if changed_ts and (payload.get("iat") or 0) < int(changed_ts):
            raise HTTPException(status_code=401, detail="Session expirée : mot de passe réinitialisé, reconnectez-vous")
    # Lot 44 : maintenance du portail (503 / session fermée) ; le super-admin n'est jamais bloqué
    from albarka_maintenance import controler_session
    await controler_session(user, payload)
    # Lot 20 : le super-admin du portail n'envoie jamais rien aux clients (envois redirigés vers ses contacts de test)
    from albarka_envoi_test import marquer_acteur
    marquer_acteur(user)
    # Lots 100-101 : compte d'un CONTACT du client (fonction, accès révocable / à durée limitée) → vue du client limitée à sa fonction
    if user.get("contact_acces"):
        from albarka_fonctions_contacts import appliquer_acces_contact
        user = await appliquer_acces_contact(user, request)
    else:
        # Lot 106 : le parcours du SUPER-ADMINISTRATEUR est tracé (consultable par le DG seulement)
        from albarka_fonctions_contacts import tracer_super_admin
        await tracer_super_admin(user, request)
    suivi.poser(await suivi.contexte_de(db, user, chemin, request.url.query if request is not None else ""))
    return user


def require_roles(allowed: List[str]):
    async def _checker(user: dict = Depends(get_current_user)) -> dict:
        roles = set(user.get("roles") or [])
        if "superviseur" in roles or (roles & set(allowed)):
            return user
        raise HTTPException(status_code=403, detail="Permission refusée")
    return _checker


def require_staff():
    async def _checker(user: dict = Depends(get_current_user)) -> dict:
        roles = set(user.get("roles") or [])
        if "client" in roles and len(roles) == 1:
            raise HTTPException(status_code=403, detail="Accès réservé au cabinet")
        return user
    return _checker


@router.post("/login", response_model=LoginResponse)
async def login(payload: LoginRequest):
    user = await db.users.find_one({"email": payload.email.lower()})
    if not user or not verify_password(payload.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Identifiants invalides")
    from albarka_maintenance import refuser_connexion_si_maintenance   # lot 44 : connexions suspendues (sauf super-admin)
    await refuser_connexion_si_maintenance(user)
    if not user.get("is_active", True):
        raise HTTPException(status_code=403, detail="Compte désactivé")

    captcha = await verify_recaptcha(payload.captcha_token)
    if not captcha["success"]:
        raise HTTPException(status_code=400, detail=f"Captcha invalide ({captcha['reason']})")

    code = generate_otp()
    session_token = generate_session_token()
    expires_at = (datetime.now(timezone.utc) + timedelta(minutes=OTP_EXPIRE_MINUTES)).isoformat()
    await db.otps.insert_one({
        "id": secrets.token_urlsafe(12),
        "user_id": user["id"],
        "session_token": session_token,
        "code": code,
        "expires_at": expires_at,
        "used": False,
        "created_at": datetime.now(timezone.utc).isoformat(),
    })

    sent = await send_otp_email(user["email"], user["full_name"], code)
    dev_otp = None if sent else code
    message = (
        "Un code de vérification a été envoyé à votre adresse email."
        if sent
        else "Service email non configuré (pilote) : code affiché ci-dessous."
    )
    return LoginResponse(needs_otp=True, session_token=session_token, message=message, dev_otp=dev_otp)


async def clients_sans_contrat_interdits() -> bool:
    """Lot 89 : vrai seulement si le super-admin a activé « Interdire l'accès aux clients sans contrat actif ».
    Lecture directe du document de réglages (évite un import circulaire) ; réglage absent = FAUX (accès autorisé)."""
    doc = await db.settings.find_one({"_id": "global"}, {"interdire_clients_sans_contrat": 1}) or {}
    return bool(doc.get("interdire_clients_sans_contrat"))


@router.post("/verify-otp", response_model=AuthTokenResponse)
async def verify_otp(payload: OtpVerifyRequest, request: Request):
    from albarka_connexion_whatsapp import tracer_connexion      # lot 118 : chaque issue de la vérification du code est tracée (jamais le code lui-même)
    otp = await db.otps.find_one({"session_token": payload.session_token, "used": False})
    if not otp:
        # Jeton absent ou déjà utilisé : cas typique d'un client qui redemande un code (le nouveau code remplace le précédent à l'écran)
        deja = await db.otps.find_one({"session_token": payload.session_token}, {"_id": 0, "user_id": 1, "used": 1, "annule": 1, "mode": 1})
        await tracer_connexion("login.otp_session_invalide", motif=("code déjà utilisé ou annulé" if deja else "jeton de session inconnu"), mode=(deja or {}).get("mode"))
        raise HTTPException(status_code=400, detail="Session invalide ou expirée")
    cible = await db.users.find_one({"id": otp["user_id"]}, {"_id": 0, "id": 1, "full_name": 1, "email": 1, "roles": 1})
    if datetime.fromisoformat(otp["expires_at"]) < datetime.now(timezone.utc):
        await tracer_connexion("login.otp_expire", compte=cible, mode=otp.get("mode") or "email")
        raise HTTPException(status_code=400, detail="Code expiré")
    if otp["code"] != payload.code.strip():
        # Lot 16 : après 5 codes faux, ce code est annulé (il faut recommencer
        # la connexion) — protège le code à 6 chiffres contre les essais au hasard.
        essais = int(otp.get("essais") or 0) + 1
        maj = {"essais": essais}
        if essais >= OTP_ESSAIS_MAX:
            maj.update({"used": True, "annule": True})
        await db.otps.update_one({"id": otp["id"]}, {"$set": maj})
        await tracer_connexion("login.otp_code_incorrect", compte=cible, mode=otp.get("mode") or "email", essai=essais)
        if essais >= OTP_ESSAIS_MAX:
            raise HTTPException(status_code=400, detail="Trop de codes incorrects. Recommencez la connexion.")
        raise HTTPException(status_code=400, detail="Code incorrect")

    await db.otps.update_one({"id": otp["id"]}, {"$set": {"used": True}})
    user = await db.users.find_one({"id": otp["user_id"]}, {"_id": 0, "password_hash": 0})
    if not user:
        raise HTTPException(status_code=401, detail="Utilisateur introuvable")
    from albarka_maintenance import refuser_connexion_si_maintenance   # lot 44
    await refuser_connexion_si_maintenance(user)
    # Liste blanche du personnel (appareils / IP / jeton temporaire) — après
    # mot de passe ET OTP ; refus = fausse « ERREUR 404 » (albarka_access.py).
    from albarka_access import check_staff_access
    access_until = await check_staff_access(user, request=request, device_id=payload.device_id,
                                            access_code=payload.access_code)
    # Feature 14 — blocage des clients sans contrat actif. Lot 89 : ce blocage est désormais un RÉGLAGE du super-admin
    # (« interdire_clients_sans_contrat », FAUX par défaut) : par défaut, un client sans contrat peut se connecter.
    roles = set(user.get("roles") or [])
    if "client" in roles and len(roles) == 1 and await clients_sans_contrat_interdits():
        from albarka_contracts import has_active_contract
        if not await has_active_contract((user.get("contact_acces") or {}).get("client_id") or user["id"]):
            # Lot 77 : le code n'est PAS consommé par ce refus. Avant, il était déjà marqué « utilisé » : au deuxième essai
            # le client lisait « Session invalide ou expirée » et ne voyait plus la vraie raison (aucun contrat actif).
            await db.otps.update_one({"id": otp["id"]}, {"$set": {"used": False}})
            raise HTTPException(
                status_code=403,
                detail=(
                    "Aucun contrat actif — veuillez contacter votre cabinet "
                    "ALBARKA pour activer votre accès."
                ),
            )
    await db.users.update_one(
        {"id": user["id"]},
        {"$set": {"last_login": datetime.now(timezone.utc).isoformat()}},
    )
    await tracer_connexion("login.otp_valide", compte=user, mode=otp.get("mode") or "email")
    token = create_access_token(user["id"], not_after=access_until)
    # Lot 104 : la connexion d'un CONTACT du client est tracée (le code reçu par e-mail ou par WhatsApp)
    from albarka_fonctions_contacts import journaliser_connexion      # contact du client ou super-administrateur (les autres comptes : rien)
    await journaliser_connexion(user, "code", request)
    return AuthTokenResponse(access_token=token, user=User(**user))


@router.get("/me", response_model=User)
async def me(user: dict = Depends(get_current_user)):
    return User(**user)


@router.get("/captcha-config")
async def captcha_config():
    """Configuration publique reCAPTCHA pour la page de connexion (pas d'auth requise)."""
    return await get_captcha_config()

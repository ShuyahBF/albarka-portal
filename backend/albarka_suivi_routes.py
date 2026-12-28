"""Lot 139 — routes : affectation des clients, visas du DG, « Voir en tant que » (les règles sont dans albarka_suivi.py)."""
from __future__ import annotations

import secrets
from datetime import datetime, timezone
from typing import List

from fastapi import APIRouter, Depends, HTTPException, Request
from jose import jwt
from pydantic import BaseModel, Field

import albarka_suivi as suivi
from albarka_auth import ALGORITHM, SECRET_KEY, get_current_user, require_roles
from albarka_models import is_admin_account
from db import db, serialize, serialize_many

router = APIRouter(tags=["Suivi des clients"])
AFFECTATEURS = ["administrateur", "dg", "direction"]       # le superviseur passe toujours
VISEURS = ["dg"]


def _nom(u: dict) -> str:
    return u.get("company") or u.get("full_name") or u.get("email") or ""


# --------------------------------------------------------------- Affectations
class Affectation(BaseModel):
    clients: List[str] = Field(default_factory=list, max_length=2000)
    restreint: bool = True


@router.get("/suivi/agents/{agent_id}")
async def lire_affectation(agent_id: str, user: dict = Depends(require_roles(AFFECTATEURS))):
    agent = await db.users.find_one({"id": agent_id, "roles": {"$ne": "client"}}, {"_id": 0})
    if not agent:
        raise HTTPException(status_code=404, detail="Collaborateur introuvable")
    clients = await db.users.find({"roles": "client", "contact_acces": {"$exists": False}},
                                  {"_id": 0, "id": 1, "company": 1, "full_name": 1, "email": 1}).to_list(2000)
    return {"agent": {"id": agent["id"], "nom": agent.get("full_name")},
            "exempte": bool(set(agent.get("roles") or []) & suivi.ROLES_JAMAIS_LIMITES),
            "restreint": bool(agent.get("suivi_restreint")), "affectes": agent.get("clients_suivis") or [],
            "clients": sorted(({"id": c["id"], "nom": _nom(c)} for c in clients), key=lambda c: c["nom"].casefold())}


@router.put("/suivi/agents/{agent_id}")
async def enregistrer_affectation(agent_id: str, payload: Affectation, user: dict = Depends(require_roles(AFFECTATEURS))):
    agent = await db.users.find_one({"id": agent_id, "roles": {"$ne": "client"}}, {"_id": 0})
    if not agent:
        raise HTTPException(status_code=404, detail="Collaborateur introuvable")
    if set(agent.get("roles") or []) & suivi.ROLES_JAMAIS_LIMITES:
        raise HTTPException(status_code=400, detail="La direction, le DG, l'administrateur et le superviseur ne sont jamais limités.")
    valides = [c["id"] async for c in db.users.find({"id": {"$in": payload.clients}, "roles": "client"}, {"_id": 0, "id": 1})]
    await db.users.update_one({"id": agent_id}, {"$set": {
        "clients_suivis": valides, "suivi_restreint": payload.restreint,
        "suivi_modifie_le": datetime.now(timezone.utc).isoformat(), "suivi_modifie_par": user["id"]}})
    return {"ok": True, "affectes": len(valides), "restreint": payload.restreint}


# --------------------------------------------------------------------- Visas
class Decision(BaseModel):
    decision: str = Field(..., pattern="^(vise|refuse)$")
    commentaire: str = Field("", max_length=600)


async def _noms_clients(lignes: list) -> list:
    ids = list({l.get("tenant_id") for l in lignes if l.get("tenant_id")})
    noms = {c["id"]: _nom(c) async for c in db.users.find({"id": {"$in": ids}}, {"_id": 0, "id": 1, "company": 1, "full_name": 1, "email": 1})}
    for l in lignes:
        l["client_nom"] = noms.get(l.get("tenant_id"), "")
        l["type"] = suivi.LIBELLES.get(l.get("collection"), l.get("collection"))
    return lignes


@router.get("/visas")
async def liste_visas(statut: str = "en_attente", user: dict = Depends(require_roles(VISEURS))):
    q = {"statut": statut} if statut in ("en_attente", "vise", "refuse") else {}
    lignes = serialize_many(await db.visas.find(q, {"_id": 0}).sort("le", -1).to_list(500))
    resume: dict = {}
    async for v in db.visas.find({"statut": "en_attente"}, {"_id": 0, "agent_id": 1, "agent_nom": 1}):
        r = resume.setdefault(v["agent_id"], {"agent_id": v["agent_id"], "agent_nom": v.get("agent_nom"), "en_attente": 0})
        r["en_attente"] += 1
    return {"items": await _noms_clients(lignes), "resume": sorted(resume.values(), key=lambda r: -r["en_attente"])}


@router.get("/visas/miens")
async def mes_visas(user: dict = Depends(get_current_user)):
    lignes = serialize_many(await db.visas.find({"agent_id": user["id"]}, {"_id": 0}).sort("le", -1).to_list(200))
    return {"items": await _noms_clients(lignes)}


@router.post("/visas/{visa_id}")
async def decider(visa_id: str, payload: Decision, user: dict = Depends(require_roles(VISEURS))):
    visa = await db.visas.find_one({"id": visa_id}, {"_id": 0})
    if not visa:
        raise HTTPException(status_code=404, detail="Traitement introuvable")
    if payload.decision == "refuse" and not payload.commentaire.strip():
        raise HTTPException(status_code=400, detail="Indiquez le motif du refus.")
    maj = {"statut": payload.decision, "commentaire": payload.commentaire.strip(),
           "decide_le": datetime.now(timezone.utc).isoformat(), "decide_par": user.get("full_name") or user.get("email")}
    # Toutes les demandes en attente sur le même élément sont tranchées ensemble
    await db.visas.update_many({"collection": visa["collection"], "item_id": visa["item_id"], "statut": "en_attente"}, {"$set": maj})
    await db.visas.update_one({"id": visa_id}, {"$set": maj})
    if visa["collection"] in suivi.LIVRABLES:
        await db[visa["collection"]].update_one({"id": visa["item_id"]}, {"$set": {"visa": payload.decision}})
    return {"ok": True}


# ----------------------------------------------------------- Voir en tant que
def _exiger_session(request: Request, user: dict) -> str:
    if not user.get("vue_par"):
        raise HTTPException(status_code=400, detail="Aucune session « Voir en tant que » en cours.")
    return user["vue_par"]["session_id"]


def _jeton(cible_id: str, acteur_id: str, session_id: str, fin: datetime) -> str:
    return jwt.encode({"sub": cible_id, "imp": acteur_id, "imp_session": session_id, "exp": fin,
                       "iat": int(datetime.now(timezone.utc).timestamp())}, SECRET_KEY, algorithm=ALGORITHM)


@router.post("/voir-en-tant-que/fin")
async def terminer(request: Request, user: dict = Depends(get_current_user)):
    await db.sessions_voir.update_one({"id": _exiger_session(request, user)},
                                      {"$set": {"fin": datetime.now(timezone.utc).isoformat()}})
    return {"ok": True}


class Mode(BaseModel):
    ro: bool


@router.post("/voir-en-tant-que/mode")
async def changer_mode(payload: Mode, request: Request, user: dict = Depends(get_current_user)):
    session_id = _exiger_session(request, user)
    suivi.poser(None)                                      # ce réglage-ci s'écrit même en lecture seule
    await db.sessions_voir.update_one({"id": session_id}, {"$set": {"ro": payload.ro}})
    return {"ro": payload.ro}


@router.get("/voir-en-tant-que/etat")
async def etat(user: dict = Depends(get_current_user)):
    vue = user.get("vue_par")
    return {"actif": bool(vue), **(vue or {})}


@router.get("/voir-en-tant-que/journal")
async def journal(user: dict = Depends(require_roles(["dg"]))):
    return {"items": serialize_many(await db.sessions_voir.find({}, {"_id": 0}).sort("debut", -1).to_list(200))}


@router.post("/voir-en-tant-que/{cible_id}")
async def ouvrir(cible_id: str, request: Request, user: dict = Depends(get_current_user)):
    if user.get("vue_par"):
        raise HTTPException(status_code=403, detail="Impossible depuis une session « Voir en tant que ».")
    if not suivi.peut_voir_en_tant_que(user):
        raise HTTPException(status_code=403, detail="Réservé au DG et au super-administrateur.")
    cible = serialize(await db.users.find_one({"id": cible_id}, {"_id": 0, "password_hash": 0}))
    if not cible:
        raise HTTPException(status_code=404, detail="Utilisateur introuvable")
    if cible["id"] == user["id"]:
        raise HTTPException(status_code=400, detail="Vous êtes déjà connecté à ce compte.")
    if "superviseur" in (cible.get("roles") or []) or is_admin_account(cible):
        raise HTTPException(status_code=403, detail="Impossible de voir en tant qu'un compte superviseur ou administrateur du portail.")
    if not cible.get("is_active", True):
        raise HTTPException(status_code=403, detail="Compte désactivé : ouverture impossible.")
    session_id, fin = secrets.token_urlsafe(12), suivi.fin_prevue()
    await db.sessions_voir.insert_one({
        "id": session_id, "acteur_id": user["id"], "acteur_nom": user.get("full_name") or user.get("email"),
        "cible_id": cible["id"], "cible_nom": _nom(cible), "debut": datetime.now(timezone.utc).isoformat(),
        "expire_le": fin.isoformat(), "fin": None, "ro": True, "actions": []})
    return {"access_token": _jeton(cible["id"], user["id"], session_id, fin), "expire_le": fin.isoformat(),
            "cible": {"id": cible["id"], "nom": _nom(cible), "roles": cible.get("roles") or []}, "user": cible,
            "accueil": "/portal" if cible.get("roles") == ["client"] else "/admin"}

"""Lots 121-122 — « Demandes à SAWALI » : niveau de réalisation de la plateforme et liste de vérification.

  GET /api/demandes-sawali/niveau-realisation          chiffres du graphique (par domaine, ensemble, points signalés)
  GET /api/demandes-sawali/niveau-realisation/page     page HTML autonome du graphique (mêmes chiffres, à l'instant de l'appel)
  GET /api/demandes-sawali/liste-verification/page     liste de vérification à remplir (page HTML autonome)

Mêmes droits que la page « Demandes à SAWALI » : DG, Direction, Secrétariat et super-admin. Rien n'est public.

Lot 122 — MISE À JOUR de l'état des lieux par le cabinet :
  - le RÉFÉRENTIEL (`ressources/niveau_realisation.json`) liste chaque fonctionnalité (numéro 1.1.1, libellé) avec le
    niveau estimé par SAWALI : en_ligne, bloque, en_partie, absent ;
  - le FORMULAIRE DE VÉRIFICATION transmis par SAWALI se reconnaît à ses champs « s<section>_<sous-section>_ko »
    (cases à cocher : ce qui est peu ou pas fonctionnel) et « …_com » (commentaire) ;
  - chaque point COCHÉ par le cabinet passe au niveau « signale » s'il était compté « en ligne » ; on retient la
    DERNIÈRE réponse de chaque répondant, et on réunit ce que chacun a signalé ;
  - le pourcentage est alors la part des fonctionnalités en ligne ET non signalées.
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Response

from albarka_auth import get_current_user
from albarka_demandes_sawali import _exiger_super_admin
from db import db

router = APIRouter(prefix="/demandes-sawali", tags=["Demandes à SAWALI"])

DOSSIER = Path(__file__).resolve().parent / "ressources"
NIVEAUX = ("en_ligne", "signale", "bloque", "en_partie", "absent")   # du meilleur au moins bon
CHAMP_KO = re.compile(r"^s(\d+)_(\d+)_ko$")          # champ « points en panne » d'une sous-section
NUMERO = re.compile(r"^\s*(\d+\.\d+\.\d+)\b")        # numéro en tête d'une option cochée : « 4.2.1 Envoi… »
COMMENTAIRE_MAX = 600


# ───────────────────────── Fonctions pures ─────────────────────────

def est_formulaire_verification(form: Dict[str, Any]) -> bool:
    """Vrai si le formulaire porte au moins un champ « s<i>_<j>_ko » (formulaire de vérification de SAWALI)."""
    return any(CHAMP_KO.match(str(c.get("id") or "")) for p in form.get("pages") or [] for c in p.get("fields") or [])


def signalements(soumissions: Iterable[Dict[str, Any]]) -> Dict[str, Any]:
    """Points signalés par le cabinet. Entrée : réponses du formulaire, de la plus récente à la plus ancienne.

    Seule la dernière réponse de chaque répondant compte (une réponse refaite remplace la précédente).
    Renvoie {"reponses": n, "derniere_le": iso | None, "points": {numéro: [commentaires]}}.
    """
    vus, points, derniere, compte = set(), {}, None, 0
    for sub in soumissions:
        qui = (sub.get("respondent_email") or sub.get("respondent_name") or "").strip().lower() or "anonyme"
        if qui in vus:
            continue        # réponse plus ancienne du même répondant : remplacée
        vus.add(qui)
        compte += 1
        derniere = max(derniere or "", str(sub.get("created_at") or "")) or None
        data = sub.get("data") or {}
        for cle, valeur in data.items():
            m = CHAMP_KO.match(str(cle))
            if not m or not isinstance(valeur, list):
                continue
            commentaire = str(data.get(f"s{m.group(1)}_{m.group(2)}_com") or "").strip()[:COMMENTAIRE_MAX]
            for option in valeur:
                n = NUMERO.match(str(option))
                # on ne garde que les points de CETTE sous-section (une option étrangère est ignorée)
                if n and n.group(1).startswith(f"{m.group(1)}.{m.group(2)}."):
                    liste = points.setdefault(n.group(1), [])
                    if commentaire and commentaire not in liste:
                        liste.append(commentaire)
    return {"reponses": compte, "derniere_le": derniere, "points": points}


def calculer(ref: Dict[str, Any], verif: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Totaux par domaine et pour l'ensemble, points signalés, pourcentage « en ligne »."""
    signales = (verif or {}).get("points") or {}
    sections, ensemble, liste = [], {n: 0 for n in NIVEAUX}, []
    for i, s in enumerate(ref.get("sections") or [], start=1):
        ligne = {"numero": i, "nom": str(s.get("nom") or ""), **{n: 0 for n in NIVEAUX}}
        for sous in s.get("sous") or []:
            for p in sous.get("points") or []:
                niveau = p.get("niveau") if p.get("niveau") in NIVEAUX else "en_ligne"
                numero = str(p.get("numero") or "")
                if numero in signales:
                    # le cabinet l'a coché : un point « en ligne » devient « signalé » ; les autres gardent leur niveau
                    if niveau == "en_ligne":
                        niveau = "signale"
                    liste.append({"numero": numero, "libelle": str(p.get("libelle") or ""), "domaine": ligne["nom"],
                                  "niveau": niveau, "commentaires": signales[numero]})
                ligne[niveau] += 1
        ligne["total"] = sum(ligne[n] for n in NIVEAUX)
        for n in NIVEAUX:
            ensemble[n] += ligne[n]
        sections.append(ligne)
    total = sum(ensemble.values())
    return {
        "etabli_le": ref.get("etabli_le"), "version": ref.get("version"), "lot": ref.get("lot"),
        "sections": sections, "ensemble": {**ensemble, "total": total},
        "pourcentage": round(100 * ensemble["en_ligne"] / total) if total else 0,   # 0 si rien de recensé
        "verification": {"formulaire": (verif or {}).get("formulaire"), "reponses": (verif or {}).get("reponses", 0),
                         "derniere_le": (verif or {}).get("derniere_le"), "signales": liste},
    }


def page_html(etat: Dict[str, Any]) -> str:
    """Page HTML autonome : le gabarit reçoit les chiffres ; « < » est neutralisé pour ne jamais fermer la balise de script."""
    gabarit = (DOSSIER / "niveau_realisation.html").read_text(encoding="utf-8")
    return gabarit.replace("__DONNEES__", json.dumps(etat, ensure_ascii=False).replace("<", "\\u003c"))


# ───────────────────────── Lecture (fichiers et base) ─────────────────────────

def _referentiel() -> Dict[str, Any]:
    try:
        return json.loads((DOSSIER / "niveau_realisation.json").read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise HTTPException(status_code=503, detail="Niveau de réalisation indisponible pour le moment") from exc


async def _verification() -> Optional[Dict[str, Any]]:
    """Réponses du cabinet au formulaire de vérification le plus récent reçu de SAWALI (None s'il n'y en a pas)."""
    formulaires = await db["forms"].find({"source.id_sawali": {"$exists": True}, "archived_at": None},
                                         {"_id": 0, "id": 1, "number": 1, "title": 1, "pages": 1, "created_at": 1}
                                         ).sort("created_at", -1).to_list(200)
    form = next((f for f in formulaires if est_formulaire_verification(f)), None)
    if not form:
        return None
    soumissions = await db["forms_submissions"].find({"form_id": form["id"]}, {"_id": 0, "data": 1, "created_at": 1,
                                                     "respondent_email": 1, "respondent_name": 1}
                                                     ).sort("created_at", -1).to_list(500)
    return {**signalements(soumissions), "formulaire": {"numero": form.get("number"), "titre": form.get("title")}}


async def lire() -> Dict[str, Any]:
    """État des lieux à l'instant de l'appel : « Actualiser » montre toujours les dernières réponses du cabinet."""
    return calculer(_referentiel(), await _verification())


# ───────────────────────── Routes ─────────────────────────

def _html(contenu: str, nom: str) -> Response:
    """Réponse HTML servie « à part » : jamais gardée en cache, type non deviné, bac à sable en accès direct."""
    return Response(content=contenu, media_type="text/html; charset=utf-8", headers={
        "Content-Disposition": f'inline; filename="{nom}"', "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
        "Content-Security-Policy": "sandbox allow-scripts; default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:",
    })


@router.get("/niveau-realisation")
async def niveau_realisation(user: dict = Depends(get_current_user)):
    _exiger_super_admin(user)
    return await lire()


@router.get("/niveau-realisation/page")
async def page_niveau_realisation(user: dict = Depends(get_current_user)):
    _exiger_super_admin(user)
    etat = await lire()
    try:
        return _html(page_html(etat), "albarka-niveau-de-realisation.html")
    except OSError as exc:
        raise HTTPException(status_code=503, detail="Page du niveau de réalisation indisponible pour le moment") from exc


@router.get("/liste-verification/page")
async def page_liste_verification(user: dict = Depends(get_current_user)):
    _exiger_super_admin(user)
    try:
        return _html((DOSSIER / "liste_verification.html").read_text(encoding="utf-8"), "albarka-liste-de-verification.html")
    except OSError as exc:
        raise HTTPException(status_code=503, detail="Liste de vérification indisponible pour le moment") from exc

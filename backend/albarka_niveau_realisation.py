"""Lot 121 — « Demandes à SAWALI » : niveau de réalisation de la plateforme (graphique et page HTML).

  GET /api/demandes-sawali/niveau-realisation        chiffres du graphique (par domaine et pour l'ensemble)
  GET /api/demandes-sawali/niveau-realisation/page   la page HTML autonome du graphique (à ouvrir ou à télécharger)

Mêmes droits que la page « Demandes à SAWALI » : DG, Direction, Secrétariat et super-admin. Rien n'est public :
les deux réponses passent par la connexion (jamais un fichier libre d'accès sur le site).
Les chiffres sont un ÉTAT DES LIEUX daté, établi par SAWALI : fichiers du dossier `ressources/`
(`niveau_realisation.json` et `niveau_realisation.html`), à remplacer ensemble à chaque nouvel état des lieux.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict

from fastapi import APIRouter, Depends, HTTPException, Response

from albarka_auth import get_current_user
from albarka_demandes_sawali import _exiger_super_admin

router = APIRouter(prefix="/demandes-sawali", tags=["Demandes à SAWALI"])

DOSSIER = Path(__file__).resolve().parent / "ressources"
NIVEAUX = ("en_ligne", "bloque", "en_partie", "absent")   # du meilleur au moins bon


def calculer(brut: Dict[str, Any]) -> Dict[str, Any]:
    """Ajoute les totaux (par domaine et pour l'ensemble) et le pourcentage « en ligne ». Fonction pure."""
    sections, ensemble = [], {n: 0 for n in NIVEAUX}
    for i, s in enumerate(brut.get("sections") or [], start=1):
        ligne = {"numero": i, "nom": str(s.get("nom") or "")}
        for n in NIVEAUX:
            ligne[n] = max(0, int(s.get(n) or 0))
            ensemble[n] += ligne[n]
        ligne["total"] = sum(ligne[n] for n in NIVEAUX)
        sections.append(ligne)
    total = sum(ensemble.values())
    return {
        "etabli_le": brut.get("etabli_le"), "version": brut.get("version"), "lot": brut.get("lot"),
        "sections": sections, "ensemble": {**ensemble, "total": total},
        # arrondi à l'entier le plus proche ; 0 si aucune fonctionnalité recensée
        "pourcentage": round(100 * ensemble["en_ligne"] / total) if total else 0,
    }


def lire() -> Dict[str, Any]:
    """Relit le fichier des chiffres à chaque appel (petit fichier) : « Actualiser » montre toujours l'état déposé."""
    try:
        return calculer(json.loads((DOSSIER / "niveau_realisation.json").read_text(encoding="utf-8")))
    except (OSError, ValueError) as exc:
        raise HTTPException(status_code=503, detail="Niveau de réalisation indisponible pour le moment") from exc


@router.get("/niveau-realisation")
async def niveau_realisation(user: dict = Depends(get_current_user)):
    _exiger_super_admin(user)
    return lire()


@router.get("/niveau-realisation/page")
async def page_niveau_realisation(user: dict = Depends(get_current_user)):
    """Page HTML autonome du graphique. Servie « à part » : bac à sable, aucun accès aux données du portail."""
    _exiger_super_admin(user)
    try:
        contenu = (DOSSIER / "niveau_realisation.html").read_text(encoding="utf-8")
    except OSError as exc:
        raise HTTPException(status_code=503, detail="Page du niveau de réalisation indisponible pour le moment") from exc
    return Response(content=contenu, media_type="text/html; charset=utf-8", headers={
        "Content-Disposition": 'inline; filename="albarka-niveau-de-realisation.html"',
        "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
        "Content-Security-Policy": "sandbox allow-scripts; default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'",
    })

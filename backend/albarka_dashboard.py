"""Dashboard & activité récente."""
from __future__ import annotations

import asyncio
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException

from albarka_auth import get_current_user
from albarka_models import (
    DASHBOARD_ROLES, client_modules, has_any_role, hide_test_accounts_filter, is_client, tenant_id_of,
)
from db import db, serialize_many

router = APIRouter(prefix="/dashboard", tags=["Dashboard"])


def _open_modules(user: dict) -> set:
    """Modules visibles : pour un client, seulement ceux que le cabinet lui a
    ouverts ; pour le cabinet, tout."""
    if is_client(user):
        return set(client_modules(user))
    return {"documents", "missions", "echeances", "historique"}


async def dashboard_user(user: dict = Depends(get_current_user)) -> dict:
    """Accès au tableau de bord : le client (son propre tableau de bord) ou un
    collaborateur ayant le lien « Tableau de bord » (DASHBOARD_ROLES). Lot 10 :
    l'Administrateur seul et le Caissier seul reçoivent un 403."""
    if is_client(user) or has_any_role(user, DASHBOARD_ROLES):
        return user
    raise HTTPException(status_code=403, detail="Tableau de bord non accessible avec vos rôles")


async def _count(collection, query: dict, allowed: bool) -> int:
    # Module fermé pour ce client : compteur à zéro (aucune donnée divulguée)
    return await collection.count_documents(query) if allowed else 0


@router.get("/summary")
async def dashboard_summary(user: dict = Depends(dashboard_user)):
    scope = {}
    if is_client(user):
        scope["tenant_id"] = tenant_id_of(user)
    mods = _open_modules(user)

    documents_total = await _count(db.documents, scope, "documents" in mods)
    documents_pending = await _count(db.documents, {**scope, "status": "en_analyse"}, "documents" in mods)
    missions_active = await _count(db.missions, {**scope, "status": {"$in": ["en_attente", "en_cours"]}}, "missions" in mods)
    missions_done = await _count(db.missions, {**scope, "status": "terminee"}, "missions" in mods)
    echeances_upcoming = await _count(db.echeances, {**scope, "status": {"$in": ["a_venir", "en_cours"]}}, "echeances" in mods)
    echeances_late = await _count(db.echeances, {**scope, "status": "en_retard"}, "echeances" in mods)

    # Additional staff-only stats
    clients_total = None
    staff_total = None
    if not is_client(user):
        # Comptes de test comptés pour le superviseur seulement
        hide = hide_test_accounts_filter(user)
        clients_total = await db.users.count_documents({"roles": "client", "contact_acces": {"$exists": False}, **hide})
        staff_total = await db.users.count_documents({"roles": {"$nin": ["client"]}, **hide})

    return {
        "documents_total": documents_total,
        "documents_pending": documents_pending,
        "missions_active": missions_active,
        "missions_done": missions_done,
        "echeances_upcoming": echeances_upcoming,
        "echeances_late": echeances_late,
        "clients_total": clients_total,
        "staff_total": staff_total,
    }


# Lot 139 : le client voit d'un coup d'œil tout ce qui le concerne, rangé par état
ETATS = ["attente", "cours", "termines", "valides", "programmes"]


@router.get("/resume-client")
async def resume_client(user: dict = Depends(dashboard_user)):
    """Une ligne par rubrique : combien d'éléments en attente, en cours, terminés, validés, programmés."""
    if not is_client(user):
        return {"lignes": [], "etats": ETATS}
    moi = {"tenant_id": tenant_id_of(user)}
    mods = _open_modules(user)
    demande = {**moi, "type": "demande_service"}
    mission = {**moi, "type": {"$ne": "demande_service"}}
    depots = {**moi, "visible": True, "is_deleted": {"$ne": True}}
    factures = {**moi, "client_visible": True}
    # (rubrique, lien, module, collection, {état: condition})
    plan = [
        ("Pièces", "/portal/documents", "documents", db.documents, {
            "attente": {**moi, "status": "recu"}, "cours": {**moi, "status": "en_analyse"}, "termines": {**moi, "status": "analyse"}}),
        ("Documents du cabinet", "/portal/documents-cabinet", "cabinet_documents", db.client_documents, {
            "attente": {**depots, "viewed_at": None}, "termines": {**depots, "viewed_at": {"$ne": None}},
            "valides": {**depots, "visa": "vise"}}),
        ("Factures", "/portal/documents-cabinet", "cabinet_documents", db.invoices, {
            "attente": {**factures, "status": {"$nin": ["paid", "proforma"]}}, "termines": {**factures, "status": "paid"}}),
        ("Missions", "/portal/missions", "missions", db.missions, {
            "attente": {**mission, "status": "en_attente"}, "cours": {**mission, "status": {"$in": ["en_cours", "en_revue"]}},
            "termines": {**mission, "status": {"$in": ["terminee", "archivee"]}}, "valides": {**mission, "visa": "vise"},
            "programmes": {**mission, "status": {"$in": ["en_attente", "en_cours"]}, "due_date": {"$nin": [None, ""]}}}),
        ("Échéances", "/portal/echeances", "echeances", db.echeances, {
            "attente": {**moi, "status": "en_retard"}, "cours": {**moi, "status": "en_cours"},
            "termines": {**moi, "status": "traitee"}, "programmes": {**moi, "status": "a_venir"}}),
        ("Demandes de services", "/portal/demandes", None, db.missions, {
            "attente": {**demande, "status": "nouvelle"}, "cours": {**demande, "status": "en_cours"},
            "termines": {**demande, "status": {"$in": ["traitee", "classee"]}}}),
    ]
    ouvertes = [p for p in plan if p[2] is None or p[2] in client_modules(user)]
    comptes = await asyncio.gather(*[p[3].count_documents(q) for p in ouvertes for q in p[4].values()])
    lignes, i = [], 0
    for nom, lien, _, _, conditions in ouvertes:
        ligne = {"rubrique": nom, "lien": lien, **{e: None for e in ETATS}}
        for etat in conditions:
            ligne[etat] = comptes[i]
            i += 1
        lignes.append(ligne)
    return {"lignes": lignes, "etats": ETATS}


@router.get("/activity")
async def dashboard_activity(limit: int = 15, user: dict = Depends(dashboard_user)):
    """Aggregate recent items across documents, missions, échéances."""
    scope = {}
    if is_client(user):
        scope["tenant_id"] = tenant_id_of(user)

    mods = _open_modules(user)
    # Chaque liste n'est renvoyée que si son module est ouvert pour ce client
    docs = await db.documents.find(scope, {"_id": 0}).sort("created_at", -1).to_list(limit) if "documents" in mods else []
    missions = await db.missions.find(scope, {"_id": 0}).sort("created_at", -1).to_list(limit) if "missions" in mods else []
    echeances = await db.echeances.find(scope, {"_id": 0}).sort("due_date", 1).to_list(limit) if "echeances" in mods else []

    return {
        "documents": serialize_many(docs),
        "missions": serialize_many(missions),
        "echeances": serialize_many(echeances),
    }


@router.get("/dispatches")
async def dashboard_dispatches(user: dict = Depends(dashboard_user)):
    """Envois du mois courant : WA délivrés, WA échoués, emails, signatures, rapports.

    Filtre par tenant pour les utilisateurs client, agrège tout pour les staff.
    """
    from datetime import datetime, timezone
    scope = {}
    if is_client(user):
        scope["tenant_id"] = tenant_id_of(user)
    now = datetime.now(timezone.utc)
    month_prefix = now.strftime("%Y-%m")

    def _month_filter(field: str):
        # ISO strings are lexicographically sortable — a prefix match is enough.
        return {field: {"$regex": f"^{month_prefix}"}}

    wa_ok = await db.wa_send_log.count_documents({**scope, **_month_filter("sent_at"), "success": True})
    wa_ko = await db.wa_send_log.count_documents({**scope, **_month_filter("sent_at"), "success": False})
    signatures = await db.signature_log.count_documents({**scope, **_month_filter("signed_at")})
    emails_sent = await db.client_reports.count_documents({**scope, **_month_filter("email_sent_at")})
    reports_generated = await db.client_reports.count_documents({**scope, **_month_filter("generated_at")})
    return {
        "month": month_prefix,
        "wa_delivered": wa_ok,
        "wa_failed": wa_ko,
        "emails_sent": emails_sent,
        "signatures": signatures,
        "reports_generated": reports_generated,
    }

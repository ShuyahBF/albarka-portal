"""Lot 139 — « Voir en tant que », clients affectés au personnel, VISA du DG, résumé du client.

En résumé (pour un développeur WinDev) :
  - une « variable de contexte » note, pour la requête en cours, QUI agit ;
  - la base de données est enveloppée (voir `BaseSuivie`) : chaque lecture et chaque écriture passe par ici,
    ce qui évite d'avoir à modifier chaque page du portail (et d'en oublier une) :
      * collaborateur « suivi » : il ne voit et ne touche que les clients qui lui sont affectés ;
      * ce qu'il crée est invisible du client tant que le DG n'a pas apposé son visa ;
      * « Voir en tant que » en lecture seule : aucune écriture ne passe, même cachée dans une consultation.
"""
from __future__ import annotations

import asyncio
import re
import secrets
from contextvars import ContextVar
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from fastapi import HTTPException

# ---------------------------------------------------------------------------
# Qui agit pendant la requête
# ---------------------------------------------------------------------------
_contexte: ContextVar[Optional[dict]] = ContextVar("albarka_suivi", default=None)

# Rôles jamais limités : ce sont eux qui affectent les clients
ROLES_JAMAIS_LIMITES = {"superviseur", "dg", "direction", "administrateur"}

# Ce qui est remis au client : créé par un collaborateur suivi, c'est caché au client jusqu'au visa
LIVRABLES = {"documents", "client_documents", "client_reports", "missions", "echeances", "invoices",
             "generated_documents", "paie_bulletins", "client_contracts", "payslips"}
# Autres traitements qui figurent aussi dans la liste des visas (sans être cachés)
TRAITEMENTS = {"contacts", "client_kyc", "accounting_entries", "accounting_accounts", "archives", "broadcasts",
               "payroll_tables", "paie_employeurs", "employees", "users", "payments", "payment_links"}
CACHES_AU_CLIENT = ["en_attente", "refuse"]
LIBELLES = {
    "documents": "Pièce", "client_documents": "Document déposé", "client_reports": "Rapport", "missions": "Mission",
    "echeances": "Échéance", "invoices": "Facture", "generated_documents": "Document produit",
    "paie_bulletins": "Bulletin de paie", "client_contracts": "Contrat", "payslips": "Fiche de paie",
    "contacts": "Contact", "client_kyc": "Identité du client", "accounting_entries": "Écriture comptable",
    "accounting_accounts": "Compte comptable", "archives": "Archive", "broadcasts": "Diffusion",
    "payroll_tables": "Tableau de paie", "paie_employeurs": "Employeur (paie)", "employees": "Salarié",
    "users": "Fiche client", "payments": "Encaissement", "payment_links": "Lien de paiement",
}
MESSAGE_ENVOI = "L'envoi au client n'est possible qu'après le visa du DG."


def _maintenant() -> str:
    return datetime.now(timezone.utc).isoformat()


def poser(contexte: Optional[dict]) -> None:
    _contexte.set(contexte)


def courant() -> Optional[dict]:
    return _contexte.get()


def envoi_bloque() -> bool:
    """Vrai si l'envoi au client doit être retenu (collaborateur suivi, élément non visé)."""
    c = courant()
    return bool(c and c.get("agent") and not c.get("envoi_autorise"))


def est_limite(user: dict) -> bool:
    """Collaborateur dont les clients sont limités à ceux qu'on lui a affectés."""
    roles = set(user.get("roles") or [])
    return bool(user.get("suivi_restreint")) and "client" not in roles and not (roles & ROLES_JAMAIS_LIMITES)


# ---------------------------------------------------------------------------
# La base enveloppée
# ---------------------------------------------------------------------------
def reelle(base):
    """La base sans les filtres (pour les besoins internes de ce module)."""
    return base._reel if isinstance(base, BaseSuivie) else base


class _SansEffet:
    """Résultat rendu quand une écriture est ignorée (lecture seule)."""
    matched_count = modified_count = deleted_count = 0
    upserted_id = inserted_id = None
    inserted_ids: list = []


class CollectionSuivie:
    def __init__(self, base, nom: str, reelle_):
        self._base, self._nom, self._col = base, nom, reelle_

    def __getattr__(self, attribut):
        return getattr(self._col, attribut)

    # --- Filtre ajouté à toute recherche ----------------------------------
    def _filtre(self, q) -> dict:
        c = courant()
        if not c:
            return q or {}
        ajouts: List[dict] = []
        interdits = c.get("interdits")
        if interdits:
            if self._nom == "users":
                ajouts.append({"id": {"$nin": interdits}})
            for champ in ("tenant_id", "client_id", "employer_id"):
                ajouts.append({champ: {"$nin": interdits}})
            if self._nom in ("wa_messages", "wa_conversation_labels") and c.get("telephones"):
                ajouts.append({"phone": {"$nin": c["telephones"]}})
        if c.get("client") and self._nom in LIVRABLES:
            ajouts.append({"visa": {"$nin": CACHES_AU_CLIENT}})
        return {"$and": [q or {}, *ajouts]} if ajouts else (q or {})

    def find(self, filtre=None, *a, **k):
        return self._col.find(self._filtre(filtre), *a, **k)

    async def find_one(self, filtre=None, *a, **k):
        return await self._col.find_one(self._filtre(filtre), *a, **k)

    async def count_documents(self, filtre=None, *a, **k):
        return await self._col.count_documents(self._filtre(filtre), *a, **k)

    async def distinct(self, cle, filtre=None, *a, **k):
        return await self._col.distinct(cle, self._filtre(filtre), *a, **k)

    def aggregate(self, etapes, *a, **k):
        f = self._filtre({})
        return self._col.aggregate(([{"$match": f}] if f else []) + list(etapes), *a, **k)

    # --- Écritures ---------------------------------------------------------
    def _lecture_seule(self) -> bool:
        c = courant()
        return bool(c and c.get("lecture_seule"))

    def _refuser_hors_perimetre(self, doc: dict) -> None:
        c = courant()
        if c and c.get("interdits"):
            if any(doc.get(champ) in c["interdits"] for champ in ("tenant_id", "client_id", "employer_id")):
                raise HTTPException(status_code=403, detail="Ce client ne vous est pas affecté.")

    def _agent(self) -> Optional[dict]:
        c = courant()
        return c.get("agent") if c else None

    async def insert_one(self, doc, *a, **k):
        if self._lecture_seule():
            return _SansEffet()
        self._refuser_hors_perimetre(doc)
        agent = self._agent()
        if agent and self._nom in LIVRABLES:
            doc["visa"] = "en_attente"
        r = await self._col.insert_one(doc, *a, **k)
        if agent and self._nom in LIVRABLES | TRAITEMENTS:
            await noter_visa(self._base, agent, self._nom, doc, "creation")
        return r

    async def insert_many(self, docs, *a, **k):
        if self._lecture_seule():
            return _SansEffet()
        docs = list(docs)
        agent = self._agent()
        for d in docs:
            self._refuser_hors_perimetre(d)
            if agent and self._nom in LIVRABLES:
                d["visa"] = "en_attente"
        r = await self._col.insert_many(docs, *a, **k)
        if agent and self._nom in LIVRABLES | TRAITEMENTS:
            for d in docs:
                await noter_visa(self._base, agent, self._nom, d, "creation")
        return r

    async def _modifier(self, methode: str, filtre, maj, *a, **k):
        if self._lecture_seule():
            return _SansEffet()
        if isinstance(maj, dict):
            self._refuser_hors_perimetre(maj.get("$set") or {})
        f = self._filtre(filtre)
        agent = self._agent()
        suivi = agent and self._nom in LIVRABLES | TRAITEMENTS
        avant = await self._col.find_one(f) if suivi else None
        r = await getattr(self._col, methode)(f, maj, *a, **k)
        if suivi:
            apres = avant or await self._col.find_one(f)
            # La fiche du collaborateur lui-même n'est pas un traitement à viser
            if apres and not (self._nom == "users" and apres.get("id") == agent["id"]):
                await noter_visa(self._base, agent, self._nom, apres, "modification" if avant else "creation")
                if not avant and self._nom in LIVRABLES:
                    await self._col.update_one({"id": apres.get("id")}, {"$set": {"visa": "en_attente"}})
        return r

    async def update_one(self, filtre, maj, *a, **k):
        return await self._modifier("update_one", filtre, maj, *a, **k)

    async def update_many(self, filtre, maj, *a, **k):
        return await self._modifier("update_many", filtre, maj, *a, **k)

    async def find_one_and_update(self, filtre, maj, *a, **k):
        return await self._modifier("find_one_and_update", filtre, maj, *a, **k)

    async def replace_one(self, filtre, doc, *a, **k):
        if self._lecture_seule():
            return _SansEffet()
        self._refuser_hors_perimetre(doc)
        return await self._col.replace_one(self._filtre(filtre), doc, *a, **k)

    async def _supprimer(self, methode: str, filtre, *a, **k):
        if self._lecture_seule():
            return _SansEffet()
        if self._agent() and self._nom in LIVRABLES | {"contacts", "users", "archives"}:
            raise HTTPException(status_code=403, detail="La suppression est réservée au DG ou à la direction.")
        return await getattr(self._col, methode)(self._filtre(filtre), *a, **k)

    async def delete_one(self, filtre, *a, **k):
        return await self._supprimer("delete_one", filtre, *a, **k)

    async def delete_many(self, filtre, *a, **k):
        return await self._supprimer("delete_many", filtre, *a, **k)

    async def find_one_and_delete(self, filtre, *a, **k):
        return await self._supprimer("find_one_and_delete", filtre, *a, **k)


class BaseSuivie:
    """La base MongoDB, avec les règles de ce module sur chaque collection."""

    def __init__(self, reel):
        self._reel = reel

    def __getattr__(self, nom):
        valeur = getattr(self._reel, nom)
        return CollectionSuivie(self, nom, valeur) if hasattr(valeur, "find_one") else valeur

    def __getitem__(self, nom):
        return CollectionSuivie(self, nom, self._reel[nom])


# ---------------------------------------------------------------------------
# Visas
# ---------------------------------------------------------------------------
def _titre(doc: dict) -> str:
    for champ in ("title", "original_filename", "full_name", "company", "number", "numero", "label", "name", "period_month"):
        if doc.get(champ):
            return str(doc[champ])[:160]
    return str(doc.get("id") or "")


async def noter_visa(base, agent: dict, collection: str, doc: dict, action: str) -> None:
    """Inscrit un traitement à viser (une seule ligne en attente par élément et par collaborateur)."""
    item = doc.get("id") or str(doc.get("_id") or "")
    if not item:
        return
    reel = reelle(base)
    cle = {"agent_id": agent["id"], "collection": collection, "item_id": item, "statut": "en_attente"}
    deja = await reel.visas.find_one(cle)
    if deja:
        await reel.visas.update_one({"id": deja["id"]}, {"$set": {"le": _maintenant(), "libelle": _titre(doc)}})
        return
    client = doc.get("tenant_id") or doc.get("client_id") or doc.get("employer_id") or (item if collection == "users" else None)
    await reel.visas.insert_one({
        **cle, "id": secrets.token_urlsafe(12), "agent_nom": agent.get("nom"), "tenant_id": client,
        "action": action, "libelle": _titre(doc), "le": _maintenant(), "commentaire": "",
    })
    try:
        asyncio.get_running_loop().create_task(_prevenir_dg(reel, agent.get("nom") or ""))
    except RuntimeError:
        pass


async def _prevenir_dg(reel, agent_nom: str) -> None:
    """Notification sur le téléphone / navigateur des DG, hors de la requête."""
    poser(None)
    try:
        from albarka_push import send_push_to_user
        async for dg in reel.users.find({"roles": "dg", "is_active": {"$ne": False}}, {"_id": 0, "id": 1}):
            await send_push_to_user(dg["id"], title="Visa demandé", body=f"{agent_nom} a un traitement à viser.",
                                    url="/admin/visas", tag="visa")
    except Exception:  # noqa: BLE001 — une notification ratée ne bloque jamais le travail
        pass


# ---------------------------------------------------------------------------
# Contexte d'un utilisateur connecté (appelé par get_current_user)
# ---------------------------------------------------------------------------
async def contexte_de(base, user: dict, chemin: str, parametres: str = "") -> Optional[dict]:
    roles = set(user.get("roles") or [])
    if "client" in roles:
        return {"client": True}
    if not est_limite(user):
        return None
    reel = reelle(base)
    affectes = set(user.get("clients_suivis") or [])
    interdits, telephones = [], []
    async for c in reel.users.find({"roles": "client"}, {"_id": 0, "id": 1, "phone": 1, "whatsapp": 1, "tenant_id": 1, "client_id": 1}):
        rattache = c.get("client_id") or c.get("tenant_id") or c["id"]
        if c["id"] not in affectes and rattache not in affectes:
            interdits.append(c["id"])
            for n in (c.get("phone"), c.get("whatsapp")):
                if n:
                    telephones += [n, n.lstrip("+"), "+" + n.lstrip("+")]
    demande = f"{chemin}?{parametres}"
    if any(i in re.split(r"[/?&=,.]", demande) for i in interdits):
        raise HTTPException(status_code=403, detail="Ce client ne vous est pas affecté.")
    # Un élément déjà visé (et sans nouvelle demande en attente) peut être envoyé au client
    morceaux = [m for m in chemin.split("/") if len(m) >= 8]
    autorise = False
    if morceaux and await reel.visas.find_one({"item_id": {"$in": morceaux}, "statut": "vise"}):
        autorise = not await reel.visas.find_one({"item_id": {"$in": morceaux}, "statut": "en_attente"})
    return {"agent": {"id": user["id"], "nom": user.get("full_name") or user.get("email")},
            "interdits": interdits, "telephones": telephones, "envoi_autorise": autorise}


# ---------------------------------------------------------------------------
# « Voir en tant que »
# ---------------------------------------------------------------------------
DUREE_MINUTES = 30
# Jamais, même hors lecture seule : tout ce qui touche à l'identité de connexion de la personne
INTERDITS = re.compile(r"/auth/|password|mot-de-passe|/pin\b|whatsapp-pin|passkey|empreinte|my-account|myaccount|/me/account|voir-en-tant-que", re.I)
SESSION = ("/api/voir-en-tant-que/fin", "/api/voir-en-tant-que/mode", "/api/voir-en-tant-que/etat")
TELEMETRIE = re.compile(r"/presence|mark-seen|/push/")


def peut_voir_en_tant_que(user: dict) -> bool:
    from albarka_models import is_admin_account
    return bool(set(user.get("roles") or []) & {"dg", "superviseur"}) or is_admin_account(user)


async def controler_session_vue(base, payload: dict, methode: str, chemin: str) -> tuple:
    """Vérifie une requête faite « en tant que » ; rend (session, personne réelle)."""
    reel = reelle(base)
    session = await reel.sessions_voir.find_one({"id": payload.get("imp_session")}, {"_id": 0})
    acteur = await reel.users.find_one({"id": payload.get("imp")}, {"_id": 0, "password_hash": 0})
    if (not session or session.get("fin") or not acteur or not acteur.get("is_active", True)
            or not peut_voir_en_tant_que(acteur) or session.get("cible_id") != payload.get("sub")):
        raise HTTPException(status_code=401, detail="Session « Voir en tant que » terminée.")
    if methode in ("POST", "PUT", "PATCH", "DELETE") and chemin not in SESSION:
        if TELEMETRIE.search(chemin):
            raise HTTPException(status_code=200, detail="ignoré")
        refus = None
        if INTERDITS.search(chemin):
            refus = "Action interdite pendant « Voir en tant que » (identité de connexion de la personne)."
        elif session.get("ro", True):
            refus = "Mode lecture seule : décochez-le dans le bandeau rouge pour agir."
        await reel.sessions_voir.update_one({"id": session["id"]}, {"$push": {"actions": {
            "le": _maintenant(), "methode": methode, "chemin": chemin, "refus": bool(refus)}}})
        if refus:
            raise HTTPException(status_code=403, detail=refus)
    return session, acteur


def fin_prevue() -> datetime:
    return datetime.now(timezone.utc) + timedelta(minutes=DUREE_MINUTES)

"""Lot 124 — configurateur de coûts des missions de terrain : formule, totaux, droits, enregistrement, page à imprimer."""
from __future__ import annotations

import os
import sys
from datetime import datetime, timezone
from pathlib import Path

os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "albarka_test")
os.environ.setdefault("JWT_SECRET_KEY", "test-secret")

import pytest
from fastapi import APIRouter, FastAPI, Header, HTTPException
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
mongomock_motor = pytest.importorskip("mongomock_motor")

import albarka_configurateur as cc  # noqa: E402

# Seul le compte administrateur du portail entre ; même le DG et le superviseur sont refusés
USERS = {"admin": {"email": "admin@sawalismartsystems.com", "roles": ["superviseur"]},
         "sup": {"email": "sup@albarka.test", "roles": ["superviseur"]},
         "dg": {"email": "dg@albarka.test", "roles": ["dg"]},
         "direction": {"email": "dir@albarka.test", "roles": ["direction"]},
         "client": {"email": "c@albarka.test", "roles": ["client"]}}
ADMIN = {"X-User": "admin"}
BASE = "/api/admin/configurateur-couts"


@pytest.fixture()
def env(monkeypatch):
    base = mongomock_motor.AsyncMongoMockClient()["albarka_lot124"]
    monkeypatch.setattr(cc, "db", base)
    app = FastAPI()
    api = APIRouter(prefix="/api")
    api.include_router(cc.router)
    app.include_router(api)

    async def fake_user(x_user: str = Header(default="")):
        if x_user not in USERS:
            raise HTTPException(status_code=401, detail="Non connecté")
        return {"id": x_user, **USERS[x_user]}
    app.dependency_overrides[cc.get_current_user] = fake_user
    with TestClient(app) as c:
        yield c


# ───────────────────────── Fonctions pures ─────────────────────────

def test_formule_du_proprietaire():
    """Coût = Prix de revient × (1 + marge / 100), arrondi au franc."""
    assert cc.cout(300000, 0) == 300000
    assert cc.cout(300000, 20) == 360000
    assert cc.cout(1000, 12.5) == 1125
    assert cc.cout(333, 10) == 366          # 366,3 → 366
    assert cc.cout(15, 10) == 17            # 16,5 → 17 (0,5 arrondi vers le haut)
    assert cc.cout(None, None) == 0 and cc.cout("abc", 20) == 0


def test_chiffrage_de_depart_retrouve_l_evaluation_du_15_12_2026():
    r = cc.calculer(cc.configuration_par_defaut())
    assert [s["periodicite"] for s in r["sections"]] == ["unique", "mensuel"]
    assert r["global"] == {"initial": 2_900_000, "mensuel": 144_000, "recurrent": 1_728_000, "total": 4_628_000, "total_revient": 4_628_000}
    hebergement = [x for x in r["sections"][1]["lignes"] if x["categorie"] == "Hébergement"]
    assert len(hebergement) == 3 and sum(x["total"] for x in hebergement) == 54_000      # l'hébergement est une catégorie réglable


def test_marge_appliquee_a_chaque_ligne_et_total_par_quantite():
    config = {"marge": 25, "mois": 6, "lignes": [
        {"categorie": "B", "intitule": "Scanner", "quantite": 3, "prix_revient": 300000, "periodicite": "unique"},
        {"categorie": "A", "intitule": "Forfait", "quantite": 2, "prix_revient": 10000, "periodicite": "mensuel"},
        {"categorie": "A", "intitule": "Atlas", "quantite": 1, "prix_revient": 35000, "periodicite": "mensuel"}]}
    r = cc.calculer(config)
    scanner = r["sections"][0]["lignes"][0]
    assert (scanner["cout"], scanner["total"], scanner["total_revient"]) == (375000, 1_125_000, 900_000)
    assert [x["intitule"] for x in r["sections"][1]["lignes"]] == ["Atlas", "Forfait"]     # rangées par catégorie puis intitulé
    assert r["sections"][1]["total"] == 43750 + 2 * 12500
    assert r["global"]["total"] == 1_125_000 + 6 * 68750 and r["global"]["total_revient"] == 900_000 + 6 * 55000
    assert cc.calculer({})["global"]["total"] == 0          # configuration vide : aucun plantage


def test_page_client_sans_prix_de_revient_ni_marge():
    config = {**cc.configuration_par_defaut(), "marge": 20, "titre": "Devis <b>test</b>"}
    quand = datetime(2026, 12, 15, 11, 30, tzinfo=timezone.utc)
    interne, client = cc.page_html(config, "interne", quand), cc.page_html(config, "client", quand)
    assert "Prix de revient" in interne and "marge appliquée : 20 %" in interne and "360 000" in interne
    assert "Prix de revient" not in client and "marge" not in client.lower() and "360 000" in client
    assert "300 000" not in client                           # aucun prix de revient ne fuit dans la version client
    assert "&lt;b&gt;test&lt;/b&gt;" in client and "<b>test</b>" not in client          # texte saisi toujours échappé
    assert "15/12/2026 11:30" in client and "window.print()" in client


# ───────────────────────── Routes ─────────────────────────

@pytest.mark.parametrize("qui,code", [("", 401), ("client", 403), ("sup", 403), ("direction", 403), ("admin", 200)])
def test_reserve_au_super_admin_et_au_dg(env, qui, code):
    """Lot 125 : ni le client, ni un superviseur, ni la Direction n'ouvrent le module ; le super admin a tout."""
    entetes = {"X-User": qui} if qui else {}
    assert env.get(BASE, headers=entetes).status_code == code
    assert env.get(f"{BASE}/page", headers=entetes).status_code == code
    assert env.get(f"{BASE}/page?version=client", headers=entetes).status_code == code
    assert env.post(f"{BASE}/reinitialiser", headers=entetes).status_code == code


def test_le_dg_consulte_sans_prix_de_revient_ni_marge(env):
    """Lot 125 : le DG voit les coûts et les totaux, imprime la version client, mais ne reçoit ni prix de revient ni marge
    et ne peut rien modifier."""
    DG = {"X-User": "dg"}
    # Le super admin règle une marge de 25 % : le DG en voit l'effet (les coûts), pas la valeur
    depart = env.get(BASE, headers=ADMIN).json()["configuration"]
    env.put(BASE, headers=ADMIN, json={**{k: depart[k] for k in ("titre", "hypotheses", "mois", "lignes")}, "marge": 25})
    r = env.get(BASE, headers=DG)
    assert r.status_code == 200
    vue = r.json()
    assert vue["acces"] == "consultation" and vue["calcul"]["global"]["total"] == 5_785_000      # 4 628 000 × 1,25
    scanner = next(x for s in vue["calcul"]["sections"] for x in s["lignes"] if "Scanner" in x["intitule"])
    assert scanner["total"] == 1_125_000 and "cout" not in scanner          # lot 126 : prix total seulement
    # Aucune trace du prix de revient ni de la marge dans la réponse entière
    assert "prix_revient" not in r.text and "total_revient" not in r.text and "marge" not in r.text and '"cout"' not in r.text
    # Impression : version client seulement
    client = env.get(f"{BASE}/page?version=client", headers=DG)
    assert client.status_code == 200 and "Prix de revient" not in client.text and "marge" not in client.text.lower()
    # Lot 126 : sur la page du DG, ni colonne « Coût » ni coût unitaire (375 000) ; seulement le prix total (1 125 000)
    assert "<th class='n'>Coût</th>" not in client.text and "375 000" not in client.text
    assert "Prix total" in client.text and "1 125 000" in client.text
    # Le super admin, lui, garde la colonne « Coût » sur sa version client
    assert "<th class='n'>Coût</th>" in env.get(f"{BASE}/page?version=client", headers=ADMIN).text
    assert env.get(f"{BASE}/page", headers=DG).status_code == 403
    assert env.get(f"{BASE}/page?version=interne", headers=DG).status_code == 403
    # Lot 127 : depuis le portail, le super admin reçoit EXACTEMENT la vue du DG (écran et page à imprimer)
    assert env.get(f"{BASE}?vue=consultation", headers=ADMIN).json() == vue
    assert env.get(f"{BASE}/page?version=total", headers=ADMIN).text.split("édité le")[1][20:] == client.text.split("édité le")[1][20:]
    assert env.get(BASE, headers=ADMIN).json()["acces"] == "complet"                 # Paramétrage : vue complète
    # Aucune écriture
    assert env.post(f"{BASE}/reinitialiser", headers=DG).status_code == 403
    assert env.put(BASE, headers=DG, json={"titre": "x", "marge": 0, "mois": 12, "lignes": []}).status_code == 403


def test_premiere_lecture_puis_enregistrement_et_retour_au_depart(env):
    depart = env.get(BASE, headers=ADMIN).json()
    assert depart["calcul"]["global"]["total"] == 4_628_000 and "Hébergement" in depart["categories"]

    # Le propriétaire règle la marge, change un prix d'hébergement et ajoute une ligne
    config = depart["configuration"]
    config["marge"] = 30
    for ligne in config["lignes"]:
        if ligne["intitule"].startswith("Render"):
            ligne["prix_revient"] = 25000
    config["lignes"].append({"categorie": " Hébergement ", "intitule": "Nom de domaine", "quantite": 1, "prix_revient": 1500, "periodicite": "mensuel"})
    r = env.put(BASE, headers=ADMIN, json={k: config[k] for k in ("titre", "hypotheses", "marge", "mois", "lignes")})
    assert r.status_code == 200, r.text
    relu = env.get(BASE, headers=ADMIN).json()
    hebergement = {x["intitule"]: x for x in relu["calcul"]["sections"][1]["lignes"] if x["categorie"] == "Hébergement"}
    assert hebergement["Render (serveur et traitement en arrière-plan)"]["cout"] == 32500
    assert hebergement["Nom de domaine"]["cout"] == 1950 and hebergement["Nom de domaine"]["id"]
    assert relu["configuration"]["modifie_par"] == "admin@sawalismartsystems.com"
    assert "&" not in env.get(f"{BASE}/page?version=client", headers=ADMIN).headers["content-security-policy"].split(";")[0] \
        and "allow-modals" in env.get(f"{BASE}/page?version=client", headers=ADMIN).headers["content-security-policy"]

    assert env.post(f"{BASE}/reinitialiser", headers=ADMIN).json()["calcul"]["global"]["total"] == 4_628_000


@pytest.mark.parametrize("modif", [{"marge": -1}, {"mois": 0}, {"titre": ""},
                                   {"lignes": [{"categorie": "", "intitule": "x", "quantite": 1, "prix_revient": 1}]},
                                   {"lignes": [{"categorie": "A", "intitule": "x", "quantite": -1, "prix_revient": 1}]},
                                   {"lignes": [{"categorie": "A", "intitule": "x", "quantite": 1, "prix_revient": 1, "periodicite": "annuel"}]}])
def test_saisies_invalides_refusees(env, modif):
    corps = {"titre": "T", "hypotheses": "", "marge": 10, "mois": 12, "lignes": [], **modif}
    assert env.put(BASE, headers=ADMIN, json=corps).status_code == 422
    assert env.get(f"{BASE}/page?version=autre", headers=ADMIN).status_code == 422

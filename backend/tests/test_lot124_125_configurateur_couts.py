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
    assert r["global"] == {"initial": 2_900_000, "mensuel": 144_700, "recurrent": 1_736_400, "total": 4_636_400, "total_revient": 4_636_400}
    hebergement = [x for x in r["sections"][1]["lignes"] if x["categorie"] == "Hébergement"]
    assert len(hebergement) == 3 and sum(x["total"] for x in hebergement) == 54_200      # l'hébergement est une catégorie réglable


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


def test_lot128_quantites_par_agent_et_par_pieces():
    """Lot 128 : changer le nombre d'agents ou de pièces change les coûts des lignes comptées par agent ou par pièces."""
    depart = cc.configuration_par_defaut()
    assert depart["hypotheses"] == "3 agents, 60 clients, environ 3 000 pièces par mois"
    r5 = cc.calculer({**depart, "agents": 5})
    scanner = next(x for x in r5["sections"][0]["lignes"] if "Scanner" in x["intitule"])
    assert (scanner["quantite_retenue"], scanner["total"]) == (5, 1_500_000)
    # Matériel : 875 000 par agent ; formation : fixe. Forfait Internet : 15 000 par agent et par mois.
    assert r5["global"]["initial"] == 5 * 875_000 + 275_000 and r5["global"]["mensuel"] == 144_700 + 2 * 15_000
    # 6 000 pièces : lecture par l'IA et stockage doublent (13 500 et 400 pour 1 000 pièces), le reste ne bouge pas
    r6 = cc.calculer({**depart, "pieces": 6000})
    assert r6["global"]["mensuel"] == 144_700 + 3 * (13_500 + 400) and r6["global"]["initial"] == 2_900_000
    ia = next(x for x in r6["sections"][1]["lignes"] if x["categorie"] == "Intelligence artificielle")
    assert (ia["quantite_retenue"], ia["total"]) == (6, 81_000)
    # 1 500 pièces : quantité retenue 1,5 ; une base inconnue compte comme « fixe »
    assert cc.calculer({"agents": 4, "pieces": 1500, "lignes": [
        {"intitule": "IA", "quantite": 1, "prix_revient": 1000, "periodicite": "mensuel", "base": "pieces"},
        {"intitule": "X", "quantite": 2, "prix_revient": 10, "periodicite": "mensuel", "base": "autre"}]})["global"]["mensuel"] == 1500 + 20
    assert cc.texte_hypotheses(1, 0, 500) == "1 agent, environ 500 pièces par mois"


def test_lot128_mise_a_niveau_d_un_chiffrage_d_avant():
    """Un chiffrage resté celui du lot 124 passe aux quantités par agent ; un chiffrage retouché garde ses lignes (fixes)."""
    ancien = {"id": "missions_terrain", "marge": 15, "mois": 24, "hypotheses": "texte libre",
              "lignes": [{"intitule": i, "quantite": q, "prix_revient": p, "periodicite": "unique"} for i, q, p in cc._LIGNES_LOT_124]}
    assert cc.mettre_a_niveau(ancien) and (ancien["marge"], ancien["mois"], ancien["agents"]) == (15, 24, 3)
    assert {x["base"] for x in ancien["lignes"]} == {"fixe", "agent", "pieces"}
    assert not cc.mettre_a_niveau(ancien)                    # une seule fois
    retouche = {"marge": 0, "lignes": [{"intitule": "Ma ligne", "quantite": 2, "prix_revient": 500, "periodicite": "unique"}]}
    assert cc.mettre_a_niveau(retouche) and retouche["lignes"][0]["base"] == "fixe" and retouche["lignes"][0]["quantite"] == 2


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
    assert vue["acces"] == "consultation" and vue["calcul"]["global"]["total"] == 5_795_500      # 4 636 400 × 1,25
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
    # Lot 128 : le DG essaie 5 agents, 6 000 pièces et 24 mois — recalculé par le serveur, rien n'est enregistré
    essai = env.get(f"{BASE}?agents=5&pieces=6000&mois=24", headers=DG)
    assert essai.status_code == 200 and "prix_revient" not in essai.text and "marge" not in essai.text and '"cout"' not in essai.text
    e = essai.json()
    assert e["configuration"] == {"titre": vue["configuration"]["titre"], "nom": "Scénario 1", "mois": 24, "agents": 5, "clients": 60, "pieces": 6000}
    mensuel = round((45_000 + 2 * 15_000 + 35_000 + 18_000 + 2 * (1_200 + 40_500) + 5_000) * 1.25)
    assert e["calcul"]["global"]["mensuel"] == mensuel and e["calcul"]["global"]["total"] == round((5 * 875_000 + 275_000) * 1.25) + 24 * mensuel
    assert env.get(BASE, headers=DG).json() == vue                                    # l'essai n'a rien enregistré
    imprime = env.get(f"{BASE}/page?version=client&agents=5&pieces=6000&mois=24", headers=DG).text
    assert "5 agents, 60 clients, environ 6 000 pièces par mois" in imprime and "durée : 24 mois" in imprime
    assert env.get(f"{BASE}?agents=0", headers=DG).status_code == 422 and env.get(f"{BASE}?mois=500", headers=DG).status_code == 422
    # Aucune écriture
    assert env.post(f"{BASE}/reinitialiser", headers=DG).status_code == 403
    assert env.put(BASE, headers=DG, json={"titre": "x", "marge": 0, "mois": 12, "lignes": []}).status_code == 403


def test_premiere_lecture_puis_enregistrement_et_retour_au_depart(env):
    depart = env.get(BASE, headers=ADMIN).json()
    assert depart["calcul"]["global"]["total"] == 4_636_400 and "Hébergement" in [c["nom"] for c in depart["categories"]]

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

    assert env.post(f"{BASE}/reinitialiser", headers=ADMIN).json()["calcul"]["global"]["total"] == 4_636_400


@pytest.mark.parametrize("modif", [{"marge": -1}, {"mois": 0}, {"titre": ""},
                                   {"lignes": [{"categorie": "", "intitule": "x", "quantite": 1, "prix_revient": 1}]},
                                   {"lignes": [{"categorie": "A", "intitule": "x", "quantite": -1, "prix_revient": 1}]},
                                   {"lignes": [{"categorie": "A", "intitule": "x", "quantite": 1, "prix_revient": 1, "periodicite": "annuel"}]}])
def test_saisies_invalides_refusees(env, modif):
    corps = {"titre": "T", "hypotheses": "", "marge": 10, "mois": 12, "lignes": [], **modif}
    assert env.put(BASE, headers=ADMIN, json=corps).status_code == 422
    assert env.get(f"{BASE}/page?version=autre", headers=ADMIN).status_code == 422


# ───────────────────────── Lot 129 : trois scénarios ─────────────────────────

def _corps(config, **changements):
    return {**{k: config[k] for k in ("titre", "nom", "agents", "clients", "pieces", "marge", "mois", "lignes")}, **changements}


def test_lot129_trois_scenarios_identiques_au_depart_puis_independants(env):
    DG = {"X-User": "dg"}
    un, deux, trois = (env.get(f"{BASE}?scenario={n}", headers=ADMIN).json() for n in (1, 2, 3))
    assert [x["nom"] for x in un["scenarios"]] == ["Scénario 1", "Scénario 2", "Scénario 3"] and deux["scenario"] == 2
    assert un["calcul"]["global"] == deux["calcul"]["global"] == trois["calcul"]["global"]            # au départ tous les mêmes
    # Le super admin règle le scénario 2 seulement : 6 agents, marge 10 %, nouveau nom, une ligne comptée par client
    lignes = deux["configuration"]["lignes"] + [{"categorie": "Suivi", "intitule": "Dossier client", "quantite": 1, "prix_revient": 1000,
                                                 "periodicite": "mensuel", "base": "client"}]
    r = env.put(f"{BASE}?scenario=2", headers=ADMIN, json=_corps(deux["configuration"], agents=6, marge=10, nom="Montée en charge", lignes=lignes))
    assert r.status_code == 200 and r.json()["scenarios"][1]["nom"] == "Montée en charge"
    assert env.get(f"{BASE}?scenario=1", headers=ADMIN).json()["calcul"] == un["calcul"]             # les autres ne bougent pas
    assert env.get(f"{BASE}?scenario=3", headers=ADMIN).json()["calcul"] == trois["calcul"]
    relu = env.get(f"{BASE}?scenario=2", headers=ADMIN).json()
    assert relu["configuration"]["agents"] == 6 and relu["calcul"]["global"]["initial"] == round((6 * 875_000 + 275_000) * 1.1)
    # Le DG voit les 3 onglets et règle le nombre de CLIENTS : la ligne « par client » suit (1 000 × 1,1 par client)
    dg = env.get(f"{BASE}?scenario=2", headers=DG).json()
    assert [x["nom"] for x in dg["scenarios"]] == ["Scénario 1", "Montée en charge", "Scénario 3"] and dg["configuration"]["clients"] == 60
    plus = env.get(f"{BASE}?scenario=2&clients=100", headers=DG).json()
    assert plus["calcul"]["global"]["mensuel"] - dg["calcul"]["global"]["mensuel"] == 40 * 1100
    assert "Montée en charge" in env.get(f"{BASE}/page?version=client&scenario=2&clients=100", headers=DG).text
    # Retour au départ du scénario 2 seulement ; numéro de scénario hors bornes refusé ; écriture toujours interdite au DG
    assert env.post(f"{BASE}/reinitialiser?scenario=2", headers=ADMIN).json()["calcul"]["global"] == un["calcul"]["global"]
    assert env.get(f"{BASE}?scenario=4", headers=ADMIN).status_code == 422 and env.get(f"{BASE}?scenario=0", headers=DG).status_code == 422
    assert env.put(f"{BASE}?scenario=3", headers=DG, json=_corps(trois["configuration"])).status_code == 403


def test_lot129_un_chiffrage_d_avant_est_recopie_dans_les_trois_scenarios(env):
    """Chiffrage unique enregistré avant le lot 129 (marge 20 %, une ligne à lui) : les 3 scénarios en partent."""
    import asyncio
    ancien = {"id": "missions_terrain", "titre": "Mon devis", "agents": 4, "clients": 10, "pieces": 2000, "marge": 20, "mois": 6,
              "lignes": [{"id": "x", "categorie": "A", "intitule": "Ma ligne", "quantite": 2, "prix_revient": 500, "periodicite": "unique", "base": "agent"}]}
    asyncio.get_event_loop().run_until_complete(cc.db.configurateur_couts.insert_one(dict(ancien)))
    for n in (1, 2, 3):
        vue = env.get(f"{BASE}?scenario={n}", headers=ADMIN).json()
        assert vue["configuration"]["marge"] == 20 and vue["configuration"]["nom"] == f"Scénario {n}"
        assert vue["calcul"]["global"]["total"] == 4 * 2 * 600


# ───────────────────────── Lot 130 : le DG enregistre ses réglages ─────────────────────────

def test_lot130_le_dg_enregistre_duree_et_hypotheses_d_un_scenario(env):
    DG = {"X-User": "dg"}
    avant = env.get(f"{BASE}?scenario=2", headers=ADMIN).json()["configuration"]
    r = env.put(f"{BASE}/hypotheses?scenario=2", headers=DG, json={"mois": 24, "agents": 5, "clients": 80, "pieces": 6000})
    assert r.status_code == 200 and r.json()["acces"] == "consultation"
    assert "prix_revient" not in r.text and "marge" not in r.text and '"cout"' not in r.text          # réponse sans rien d'interne
    # Relu par le DG : ses réglages sont gardés, pour ce scénario seulement
    relu = env.get(f"{BASE}?scenario=2", headers=DG).json()
    assert relu["configuration"] == {"titre": avant["titre"], "nom": "Scénario 2", "mois": 24, "agents": 5, "clients": 80, "pieces": 6000}
    assert relu["calcul"]["global"]["initial"] == 5 * 875_000 + 275_000
    assert env.get(f"{BASE}?scenario=1", headers=DG).json()["configuration"]["agents"] == 3
    # Côté super admin : mêmes hypothèses, lignes et marge intactes
    apres = env.get(f"{BASE}?scenario=2", headers=ADMIN).json()["configuration"]
    assert (apres["agents"], apres["clients"], apres["pieces"], apres["mois"]) == (5, 80, 6000, 24)
    assert apres["lignes"] == avant["lignes"] and apres["marge"] == avant["marge"]
    assert apres["hypotheses"] == "5 agents, 80 clients, environ 6 000 pièces par mois"
    # Champs en trop ignorés (pas de marge ni de lignes par cette route) ; valeurs hors bornes et autres comptes refusés
    env.put(f"{BASE}/hypotheses?scenario=2", headers=DG, json={"mois": 12, "agents": 3, "clients": 60, "pieces": 3000, "marge": 99, "lignes": []})
    intact = env.get(f"{BASE}?scenario=2", headers=ADMIN).json()["configuration"]
    assert intact["marge"] == avant["marge"] and intact["lignes"] == avant["lignes"]
    assert env.put(f"{BASE}/hypotheses", headers=DG, json={"mois": 12, "agents": 0, "clients": 60, "pieces": 3000}).status_code == 422
    for qui in ("sup", "direction", "client"):
        assert env.put(f"{BASE}/hypotheses", headers={"X-User": qui}, json={"mois": 12, "agents": 3, "clients": 60, "pieces": 3000}).status_code == 403


# ───────────────────────── Lot 131 : catégories gérées par le super admin ─────────────────────────

def test_lot131_le_super_admin_gere_les_categories(env):
    CAT = f"{BASE}/categories"
    depart = env.get(BASE, headers=ADMIN).json()
    noms = [c["nom"] for c in depart["categories"]]
    assert noms == ["Connexion", "Hébergement", "Intelligence artificielle", "Matériel de terrain", "Messagerie", "Mise en service"]
    assert next(c for c in depart["categories"] if c["nom"] == "Hébergement")["lignes"] == 9          # 3 lignes × 3 scénarios
    # Créer : proposée aussitôt, sans ligne ; doublon refusé (même sans la même casse)
    r = env.post(CAT, headers=ADMIN, json={"nom": "  Déplacements "})
    assert r.status_code == 200 and {"nom": "Déplacements", "lignes": 0} in r.json()["categories"]
    assert env.post(CAT, headers=ADMIN, json={"nom": "déplacements"}).status_code == 409
    assert env.post(CAT, headers=ADMIN, json={"nom": "hébergement"}).status_code == 409
    # Renommer : les lignes des 3 scénarios suivent ; nom déjà pris ou catégorie inconnue refusés
    r = env.put(CAT, headers=ADMIN, json={"ancien": "Hébergement", "nom": "Infrastructure"})
    assert r.status_code == 200 and {"nom": "Infrastructure", "lignes": 9} in r.json()["categories"]
    for n in (1, 2, 3):
        lignes = env.get(f"{BASE}?scenario={n}", headers=ADMIN).json()["configuration"]["lignes"]
        assert sum(x["categorie"] == "Infrastructure" for x in lignes) == 3 and not any(x["categorie"] == "Hébergement" for x in lignes)
    assert env.put(CAT, headers=ADMIN, json={"ancien": "Infrastructure", "nom": "Connexion"}).status_code == 409
    assert env.put(CAT, headers=ADMIN, json={"ancien": "Inconnue", "nom": "X"}).status_code == 404
    # Supprimer : refusé tant qu'une ligne la porte ; accepté pour une catégorie libre
    assert env.delete(f"{CAT}?nom=Infrastructure", headers=ADMIN).status_code == 409
    r = env.delete(f"{CAT}?nom=Déplacements", headers=ADMIN)
    assert r.status_code == 200 and "Déplacements" not in [c["nom"] for c in r.json()["categories"]]
    assert env.delete(f"{CAT}?nom=Déplacements", headers=ADMIN).status_code == 404
    # La liste survit à l'enregistrement d'un scénario et à sa remise au départ
    env.post(CAT, headers=ADMIN, json={"nom": "Assurance"})
    env.post(f"{BASE}/reinitialiser?scenario=2", headers=ADMIN)
    apres = [c["nom"] for c in env.get(f"{BASE}?scenario=2", headers=ADMIN).json()["categories"]]
    assert "Assurance" in apres and "Infrastructure" in apres and "Hébergement" in apres     # scénario 2 revenu aux lignes de départ
    # Réservé au super admin : le DG ne gère pas les catégories et ne reçoit pas la liste
    for qui in ("dg", "sup", "direction", "client"):
        e = {"X-User": qui}
        assert env.post(CAT, headers=e, json={"nom": "X"}).status_code == 403
        assert env.put(CAT, headers=e, json={"ancien": "Connexion", "nom": "X"}).status_code == 403
        assert env.delete(f"{CAT}?nom=Assurance", headers=e).status_code == 403
    assert "categories" not in env.get(BASE, headers={"X-User": "dg"}).json() or env.get(BASE, headers={"X-User": "dg"}).json()["categories"] == []


def test_lot132_copie_d_un_scenario_vers_un_autre(env):
    """Le super admin recopie un scénario dans un autre : la cible prend marge, hypothèses et lignes, garde son nom ;
    la source et le troisième scénario ne bougent pas ; le DG ne peut pas copier."""
    deux = env.get(f"{BASE}?scenario=2", headers=ADMIN).json()
    trois_avant = env.get(f"{BASE}?scenario=3", headers=ADMIN).json()
    lignes = deux["configuration"]["lignes"][:-1]                                    # une ligne en moins dans le scénario 2
    env.put(f"{BASE}?scenario=2", headers=ADMIN, json=_corps(deux["configuration"], agents=6, marge=10, nom="Montée en charge", lignes=lignes))
    env.put(f"{BASE}?scenario=1", headers=ADMIN, json=_corps(deux["configuration"], nom="Prudent"))
    source = env.get(f"{BASE}?scenario=2", headers=ADMIN).json()
    # 2 vers 1
    r = env.post(f"{BASE}/copier?source=2&cible=1", headers=ADMIN)
    assert r.status_code == 200 and [x["nom"] for x in r.json()["scenarios"]] == ["Prudent", "Montée en charge", "Scénario 3"]
    un = env.get(f"{BASE}?scenario=1", headers=ADMIN).json()
    assert un["calcul"] == source["calcul"] and un["configuration"]["agents"] == 6 and un["configuration"]["marge"] == 10
    assert un["configuration"]["nom"] == "Prudent" and len(un["configuration"]["lignes"]) == len(lignes)
    relu = env.get(f"{BASE}?scenario=2", headers=ADMIN).json()                           # la source ne bouge pas
    assert relu["configuration"] == source["configuration"] and relu["calcul"] == source["calcul"]
    assert env.get(f"{BASE}?scenario=3", headers=ADMIN).json()["calcul"] == trois_avant["calcul"]
    # Copie indépendante : modifier ensuite le scénario 1 ne change pas le 2
    env.put(f"{BASE}?scenario=1", headers=ADMIN, json=_corps(un["configuration"], agents=9))
    assert env.get(f"{BASE}?scenario=2", headers=ADMIN).json()["configuration"]["agents"] == 6
    # 1 vers 3, puis refus : même scénario, numéro hors bornes, DG
    assert env.post(f"{BASE}/copier?source=1&cible=3", headers=ADMIN).status_code == 200
    assert env.get(f"{BASE}?scenario=3", headers=ADMIN).json()["configuration"]["agents"] == 9
    assert env.post(f"{BASE}/copier?source=2&cible=2", headers=ADMIN).status_code == 400
    assert env.post(f"{BASE}/copier?source=1&cible=4", headers=ADMIN).status_code == 422
    assert env.post(f"{BASE}/copier?source=1&cible=2", headers={"X-User": "dg"}).status_code == 403


def test_lot133_graphique_des_trois_scenarios_pour_le_super_admin_et_le_dg(env):
    """L'onglet « Graphiques » reçoit, par scénario, coût initial, récurrent par mois et coût global ; le DG reçoit la
    même chose, sans prix de revient ni marge ; les autres rôles sont refusés."""
    deux = env.get(f"{BASE}?scenario=2", headers=ADMIN).json()
    env.put(f"{BASE}?scenario=2", headers=ADMIN, json=_corps(deux["configuration"], agents=6, marge=10, nom="Montée en charge"))
    attendu = env.get(f"{BASE}?scenario=2", headers=ADMIN).json()["calcul"]
    r = env.get(f"{BASE}/graphique", headers={"X-User": "dg"})
    assert r.status_code == 200 and r.json() == env.get(f"{BASE}/graphique", headers=ADMIN).json()
    un, d, trois = r.json()["scenarios"]
    assert un == {"numero": 1, "nom": "Scénario 1", "mois": 12, "initial": 2_900_000, "mensuel": 144_700,
                  "recurrent": 1_736_400, "total": 4_636_400} and trois["total"] == 4_636_400
    assert d["nom"] == "Montée en charge" and d["total"] == attendu["global"]["total"] == d["initial"] + d["mensuel"] * d["mois"]
    assert "revient" not in r.text and "marge" not in r.text
    # Les réglages enregistrés par le DG se retrouvent au relevé suivant (actualisation de l'onglet)
    env.put(f"{BASE}/hypotheses?scenario=3", headers={"X-User": "dg"}, json={"mois": 24, "agents": 3, "clients": 60, "pieces": 3000})
    assert env.get(f"{BASE}/graphique", headers=ADMIN).json()["scenarios"][2]["total"] == 2_900_000 + 144_700 * 24
    assert env.get(f"{BASE}/graphique", headers={"X-User": "sup"}).status_code == 403


# ───────────────────────── Lot 136 — export et import ─────────────────────────

def test_lot136_export_puis_import_conserve_les_intitules_existants(env):
    """L'export donne catégories, éléments et coûts ; à l'import, un intitulé déjà présent est MIS À JOUR (intitulé gardé,
    autres champs repris du fichier), un élément nouveau est ajouté, une catégorie nouvelle rejoint la liste."""
    export = env.get(f"{BASE}/export", headers=ADMIN)
    assert export.status_code == 200 and "attachment" in export.headers["content-disposition"]
    fichier = export.json()
    assert fichier["format"] == "configurateur-couts" and fichier["origine"] == "ALBARKA" and len(fichier["scenarios"]) == 3
    premiere = fichier["scenarios"][0]["lignes"][0]
    assert set(premiere) == {"categorie", "intitule", "quantite", "prix_revient", "periodicite", "base"}   # aucun identifiant interne
    avant = env.get(BASE, headers=ADMIN).json()["configuration"]
    nombre, marge = len(avant["lignes"]), avant["marge"]

    # Fichier modifié : un intitulé existant avec un autre prix, un élément nouveau, une catégorie nouvelle, une autre marge
    fichier["scenarios"] = [{"numero": 1, "nom": "Venu d'ailleurs", "marge": 77, "mois": 36, "lignes": [
        {**premiere, "intitule": "  " + premiere["intitule"].upper() + " ", "prix_revient": 1, "quantite": 99},
        {"categorie": "Logiciels", "intitule": "Licence de signature", "quantite": 2, "prix_revient": 40000, "periodicite": "mensuel", "base": "agent"}]}]
    fichier["categories"] = ["Logiciels", "Sécurité"]
    r = env.post(f"{BASE}/import", json=fichier, headers=ADMIN)
    assert r.status_code == 200, r.text
    assert r.json()["import"] == {"ajoutees": 1, "mises_a_jour": 1, "inchangees": 0, "categories": 2}
    apres = r.json()["configuration"]
    assert len(apres["lignes"]) == nombre + 1 and apres["marge"] == marge              # marge du scénario conservée
    gardee = next(x for x in apres["lignes"] if x["intitule"] == premiere["intitule"])
    assert gardee["prix_revient"] == 1 and gardee["quantite"] == 99                      # intitulé gardé, autres champs du fichier
    assert sum(1 for x in apres["lignes"] if x["intitule"].strip().lower() == premiere["intitule"].lower()) == 1   # jamais doublée
    ajoutee = next(x for x in apres["lignes"] if x["intitule"] == "Licence de signature")
    assert (ajoutee["categorie"], ajoutee["quantite"], ajoutee["prix_revient"], ajoutee["periodicite"], ajoutee["base"]) == ("Logiciels", 2, 40000, "mensuel", "agent")
    assert {"Logiciels", "Sécurité"} <= {c["nom"] for c in r.json()["categories"]}
    # Les scénarios 2 et 3, absents du fichier, ne bougent pas ; un second import identique n'ajoute plus rien
    assert len(env.get(f"{BASE}?scenario=2", headers=ADMIN).json()["configuration"]["lignes"]) == nombre
    assert env.post(f"{BASE}/import", json=fichier, headers=ADMIN).json()["import"] == {"ajoutees": 0, "mises_a_jour": 0, "inchangees": 2, "categories": 0}


def test_lot136_import_refuse_un_fichier_etranger_et_les_autres_comptes(env):
    """Seul le compte qui a la saisie exporte et importe (le fichier porte les prix de revient) ; fichier inconnu refusé."""
    for qui in ("dg", "sup", "client"):
        assert env.get(f"{BASE}/export", headers={"X-User": qui}).status_code == 403
        assert env.post(f"{BASE}/import", json={}, headers={"X-User": qui}).status_code == 403
    assert env.post(f"{BASE}/import", json={"format": "autre", "scenarios": []}, headers=ADMIN).status_code == 422
    mauvais = {"format": "configurateur-couts", "version": 1, "scenarios": [{"numero": 1, "lignes": [
        {"categorie": "X", "intitule": "Y", "periodicite": "annuel"}]}]}
    assert env.post(f"{BASE}/import", json=mauvais, headers=ADMIN).status_code == 422
    double = {"format": "configurateur-couts", "version": 1, "scenarios": [{"numero": 2}, {"numero": 2}]}
    assert env.post(f"{BASE}/import", json=double, headers=ADMIN).status_code == 422

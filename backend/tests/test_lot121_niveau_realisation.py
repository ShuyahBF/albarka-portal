"""Lots 121-122 — niveau de réalisation et liste de vérification dans « Demandes à SAWALI » :
droits, totaux, mise à jour par les réponses du cabinet au formulaire de vérification, pages HTML."""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "albarka_test")
os.environ.setdefault("JWT_SECRET_KEY", "test-secret")

import pytest
from fastapi import APIRouter, FastAPI, Header, HTTPException
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
mongomock_motor = pytest.importorskip("mongomock_motor")

import albarka_niveau_realisation as nr  # noqa: E402

USERS = {"sup": ["superviseur"], "dg": ["dg"], "dir": ["direction"], "secr": ["secretariat"],
         "client": ["client"], "compta": ["comptable"]}
CHEMINS = ("/api/demandes-sawali/niveau-realisation", "/api/demandes-sawali/niveau-realisation/page",
           "/api/demandes-sawali/liste-verification/page")
DG = {"X-User": "dg"}
# Formulaire de vérification tel que SAWALI le transmet (seuls les identifiants des champs comptent ici)
FORMULAIRE = {"id": "f1", "number": "FORM-ALBARKA-0004", "title": "ALBARKA — Vérification", "archived_at": None,
              "created_at": "2026-12-14T12:45:00+00:00", "source": {"id_sawali": "x1"},
              "pages": [{"id": "p1", "fields": [{"id": "s1_1_ko", "type": "multiselect"}, {"id": "s1_1_com", "type": "textarea"}]}]}


@pytest.fixture()
def env(monkeypatch):
    base = mongomock_motor.AsyncMongoMockClient()["albarka_lot122"]
    monkeypatch.setattr(nr, "db", base)
    app = FastAPI()
    api = APIRouter(prefix="/api")
    api.include_router(nr.router)
    app.include_router(api)

    async def fake_user(x_user: str = Header(default="")):
        if x_user not in USERS:
            raise HTTPException(status_code=401, detail="Non connecté")
        return {"id": x_user, "roles": USERS[x_user]}
    app.dependency_overrides[nr.get_current_user] = fake_user
    with TestClient(app) as c:
        c.base = base
        yield c


def _ecrire(env, collection, docs):
    env.portal.call(env.base[collection].insert_many, [dict(d) for d in docs])


# ───────────────────────── Fonctions pures ─────────────────────────

REF = {"sections": [{"nom": "A", "sous": [{"numero": "1.1", "points": [
    {"numero": "1.1.1", "libelle": "Un", "niveau": "en_ligne"}, {"numero": "1.1.2", "libelle": "Deux", "niveau": "en_ligne"},
    {"numero": "1.1.3", "libelle": "Trois", "niveau": "bloque"}, {"numero": "1.1.4", "libelle": "Quatre", "niveau": "absent"}]}]}]}


def test_calcul_sans_reponse():
    r = nr.calculer(REF)
    assert r["ensemble"] == {"en_ligne": 2, "signale": 0, "bloque": 1, "en_partie": 0, "absent": 1, "total": 4}
    assert r["pourcentage"] == 50 and r["verification"]["reponses"] == 0 and r["verification"]["signales"] == []
    assert nr.calculer({})["pourcentage"] == 0      # rien de recensé : pas de division par zéro


def test_un_point_coche_passe_en_signale_les_autres_gardent_leur_niveau():
    r = nr.calculer(REF, {"reponses": 1, "points": {"1.1.2": ["Message d'erreur"], "1.1.3": []}})
    assert r["ensemble"]["en_ligne"] == 1 and r["ensemble"]["signale"] == 1 and r["ensemble"]["bloque"] == 1
    assert r["pourcentage"] == 25
    assert [(p["numero"], p["niveau"]) for p in r["verification"]["signales"]] == [("1.1.2", "signale"), ("1.1.3", "bloque")]


def test_signalements_derniere_reponse_de_chaque_repondant():
    subs = [   # de la plus récente à la plus ancienne
        {"respondent_email": "awa.badini@gmail.com", "created_at": "2026-12-16", "data": {"s1_1_ko": ["1.1.2 Deux"], "s1_1_com": "Ne s'ouvre pas"}},
        {"respondent_email": "autre@gmail.com", "created_at": "2026-12-15", "data": {"s4_2_ko": ["4.2.1 Envoi", "9.9.9 Étranger", "sans numéro"], "s4_2_com": ""}},
        {"respondent_email": "AWA.badini@gmail.com", "created_at": "2026-12-14", "data": {"s1_1_ko": ["1.1.1 Un"]}},   # remplacée
        {"respondent_email": "x@gmail.com", "created_at": "2026-12-13", "data": {"s1_1_ko": "1.1.1 Un", "nom": "x"}},   # valeur mal formée : ignorée
    ]
    r = nr.signalements(subs)
    assert r["reponses"] == 3 and r["derniere_le"] == "2026-12-16"
    assert r["points"] == {"1.1.2": ["Ne s'ouvre pas"], "4.2.1": []}


def test_reconnaissance_du_formulaire_de_verification():
    assert nr.est_formulaire_verification(FORMULAIRE)
    assert not nr.est_formulaire_verification({"pages": [{"fields": [{"id": "nom"}, {"id": "s1_ko"}]}]})


# ───────────────────────── Routes ─────────────────────────

@pytest.mark.parametrize("qui", ["sup", "dg", "dir", "secr"])
def test_dg_super_admin_direction_secretariat_y_accedent(env, qui):
    r = env.get(CHEMINS[0], headers={"X-User": qui})
    assert r.status_code == 200 and r.json()["ensemble"]["total"] == 179 and r.json()["pourcentage"] == 94
    for chemin in CHEMINS[1:]:
        p = env.get(chemin, headers={"X-User": qui})
        assert p.status_code == 200 and p.headers["content-type"].startswith("text/html")
        assert "sandbox" in p.headers["content-security-policy"] and p.headers["cache-control"] == "private, no-store"


@pytest.mark.parametrize("qui, code", [("client", 403), ("compta", 403), ("", 401)])
def test_refuse_aux_autres(env, qui, code):
    for chemin in CHEMINS:
        assert env.get(chemin, headers={"X-User": qui}).status_code == code


def test_les_reponses_du_cabinet_mettent_a_jour_l_etat_des_lieux(env):
    _ecrire(env, "forms", [FORMULAIRE, {"id": "f0", "source": {"id_sawali": "x0"}, "archived_at": None, "created_at": "2026-12-01",
                                        "pages": [{"fields": [{"id": "avis"}]}]}])
    avant = env.get(CHEMINS[0], headers=DG).json()
    assert avant["verification"]["formulaire"]["numero"] == "FORM-ALBARKA-0004" and avant["verification"]["reponses"] == 0
    _ecrire(env, "forms_submissions", [
        {"id": "r1", "form_id": "f1", "created_at": "2026-12-15T09:00:00+00:00", "respondent_email": "awa.badini@gmail.com",
         "data": {"s1_1_ko": ["1.1.2 Connexion par code PIN envoyé par WhatsApp", "1.1.1 Connexion par code reçu par e-mail"], "s1_1_com": "<b>Code jamais reçu</b>"}},
        {"id": "r0", "form_id": "f0", "created_at": "2026-12-16T09:00:00+00:00", "data": {"s1_1_ko": ["1.1.4 Déconnexion"]}},   # autre formulaire : ignoré
    ])
    apres = env.get(CHEMINS[0], headers=DG).json()
    assert apres["ensemble"]["en_ligne"] == 168 and apres["ensemble"]["signale"] == 1 and apres["ensemble"]["total"] == 179
    assert apres["verification"]["reponses"] == 1 and [p["numero"] for p in apres["verification"]["signales"]] == ["1.1.1", "1.1.2"]
    assert apres["sections"][0]["signale"] == 1
    # la page HTML porte les mêmes chiffres, et un commentaire du cabinet ne peut pas y injecter de balise
    html = env.get(CHEMINS[1], headers=DG).text
    donnees = json.loads(html.split("const D = ", 1)[1].split(";\n", 1)[0])
    assert donnees == apres and "<b>Code jamais reçu" not in html and "__DONNEES__" not in html


def test_referentiel_coherent_avec_la_liste_de_verification(env):
    ref = json.loads((nr.DOSSIER / "niveau_realisation.json").read_text(encoding="utf-8"))
    points = [p for s in ref["sections"] for x in s["sous"] for p in x["points"]]
    assert len(points) == 179 and len({p["numero"] for p in points}) == 179
    liste = env.get(CHEMINS[2], headers=DG).text
    assert "REFERENTIEL" in liste and all(p["libelle"].replace('"', '\\"') in liste or p["libelle"] in liste for p in points[:20])

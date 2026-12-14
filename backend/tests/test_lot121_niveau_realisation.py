"""Lot 121 — niveau de réalisation dans « Demandes à SAWALI » : droits, totaux, accord entre les chiffres et la page HTML."""
from __future__ import annotations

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

import albarka_niveau_realisation as nr  # noqa: E402

USERS = {"sup": ["superviseur"], "dg": ["dg"], "dir": ["direction"], "secr": ["secretariat"],
         "client": ["client"], "compta": ["comptable"]}


@pytest.fixture()
def env():
    app = FastAPI()
    api = APIRouter(prefix="/api")
    api.include_router(nr.router)
    app.include_router(api)

    async def fake_user(x_user: str = Header(default="")):
        if x_user not in USERS:
            raise HTTPException(status_code=401, detail="Non connecté")
        return {"id": x_user, "roles": USERS[x_user]}
    app.dependency_overrides[nr.get_current_user] = fake_user
    return TestClient(app)


def test_calcul_des_totaux():
    r = nr.calculer({"sections": [{"nom": "A", "en_ligne": 3, "bloque": 1}, {"nom": "B", "en_ligne": 5, "absent": 1}]})
    assert r["ensemble"] == {"en_ligne": 8, "bloque": 1, "en_partie": 0, "absent": 1, "total": 10}
    assert r["pourcentage"] == 80 and [s["total"] for s in r["sections"]] == [4, 6] and r["sections"][1]["numero"] == 2
    assert nr.calculer({})["pourcentage"] == 0      # aucun domaine : pas de division par zéro


@pytest.mark.parametrize("qui", ["sup", "dg", "dir", "secr"])
def test_dg_super_admin_direction_secretariat_y_accedent(env, qui):
    r = env.get("/api/demandes-sawali/niveau-realisation", headers={"X-User": qui})
    assert r.status_code == 200 and r.json()["ensemble"]["total"] == 179 and r.json()["pourcentage"] == 94
    p = env.get("/api/demandes-sawali/niveau-realisation/page", headers={"X-User": qui})
    assert p.status_code == 200 and p.headers["content-type"].startswith("text/html")
    assert "sandbox" in p.headers["content-security-policy"] and p.headers["cache-control"] == "private, no-store"


@pytest.mark.parametrize("qui, code", [("client", 403), ("compta", 403), ("", 401)])
def test_refuse_aux_autres(env, qui, code):
    for chemin in ("/api/demandes-sawali/niveau-realisation", "/api/demandes-sawali/niveau-realisation/page"):
        assert env.get(chemin, headers={"X-User": qui}).status_code == code


def test_la_page_html_dit_les_memes_chiffres(env):
    """Les deux fichiers se remplacent ENSEMBLE : la page ne doit jamais contredire le graphique du portail."""
    d = env.get("/api/demandes-sawali/niveau-realisation", headers={"X-User": "dg"}).json()
    html = env.get("/api/demandes-sawali/niveau-realisation/page", headers={"X-User": "dg"}).text
    assert f"<b>{d['pourcentage']} %</b>" in html
    for s in d["sections"]:
        assert f"<td>{s['numero']}. {s['nom']}</td><td class=\"n\">{s['en_ligne']}</td>" in html
    e = d["ensemble"]
    assert f"<td>Ensemble</td><td class=\"n\">{e['en_ligne']}</td><td class=\"n\">{e['bloque']}</td><td class=\"n\">{e['en_partie']}</td><td class=\"n\">{e['absent']}</td><td class=\"n\">{e['total']}</td>" in html

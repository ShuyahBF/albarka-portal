"""Lot 139 — « Voir en tant que », clients affectés, visa du DG, résumé du client. MongoDB simulé, vraie connexion par jeton."""
from __future__ import annotations

import asyncio
import os
import sys
from pathlib import Path

os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "albarka_test")
os.environ.setdefault("JWT_SECRET_KEY", "test-secret")

import pytest
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
mongomock_motor = pytest.importorskip("mongomock_motor")

import db as db_module  # noqa: E402
import albarka_auth  # noqa: E402
import albarka_dashboard  # noqa: E402
import albarka_echeances  # noqa: E402
import albarka_missions  # noqa: E402
import albarka_suivi  # noqa: E402
import albarka_suivi_routes  # noqa: E402

U = {
    "dg": {"id": "u-dg-000001", "email": "dg@albarka.bf", "full_name": "DG", "roles": ["dg"]},
    "agent": {"id": "u-agent-0001", "email": "a@albarka.bf", "full_name": "Agent", "roles": ["comptable"]},
    "c1": {"id": "client-000001", "email": "c1@exemple.bf", "full_name": "Client Un", "roles": ["client"]},
    "c2": {"id": "client-000002", "email": "c2@exemple.bf", "full_name": "Client Deux", "roles": ["client"]},
}


@pytest.fixture()
def env(monkeypatch):
    brut = mongomock_motor.AsyncMongoMockClient()["albarka_lot139"]
    base = albarka_suivi.BaseSuivie(brut)
    ancienne = db_module.db
    for mod in list(sys.modules.values()):
        if getattr(mod, "db", None) is ancienne and getattr(mod, "__name__", "").startswith(("albarka_", "db")):
            monkeypatch.setattr(mod, "db", base)
    asyncio.run(brut.users.insert_many([dict(u, is_active=True) for u in U.values()]))
    app = FastAPI()
    api = APIRouter(prefix="/api")
    for r in (albarka_suivi_routes.router, albarka_missions.router, albarka_echeances.router, albarka_dashboard.router):
        api.include_router(r)
    app.include_router(api)
    with TestClient(app) as c:
        yield c, brut
    albarka_suivi.poser(None)


def h(qui):
    return {"Authorization": "Bearer " + albarka_auth.create_access_token(U[qui]["id"])}


def mission(client):
    return {"tenant_id": U[client]["id"], "title": f"Mission {client}", "type": "tenue_comptable"}


def test_clients_affectes_et_visa(env):
    c, brut = env
    affecter = {"clients": [U["c1"]["id"]], "restreint": True}
    assert c.put(f"/api/suivi/agents/{U['agent']['id']}", headers=h("agent"), json=affecter).status_code == 403
    assert c.put(f"/api/suivi/agents/{U['agent']['id']}", headers=h("dg"), json=affecter).status_code == 200
    assert c.post("/api/missions", headers=h("dg"), json=mission("c2")).status_code == 200
    # L'agent ne voit ni ne touche le client qui ne lui est pas affecté
    assert c.get("/api/missions", headers=h("agent")).json() == []
    assert c.post("/api/missions", headers=h("agent"), json=mission("c2")).status_code == 403
    faite = c.post("/api/missions", headers=h("agent"), json=mission("c1"))
    assert faite.status_code == 200, faite.text
    assert [m["title"] for m in c.get("/api/missions", headers=h("agent")).json()] == ["Mission c1"]
    # Invisible du client tant que le DG n'a pas visé
    assert c.get("/api/missions", headers=h("c1")).json() == []
    visas = c.get("/api/visas", headers=h("dg")).json()
    assert visas["resume"][0]["en_attente"] == 1 and visas["items"][0]["client_nom"] == "Client Un"
    assert c.get("/api/visas", headers=h("agent")).status_code == 403
    vid = visas["items"][0]["id"]
    assert c.post(f"/api/visas/{vid}", headers=h("dg"), json={"decision": "refuse"}).status_code == 400
    assert c.post(f"/api/visas/{vid}", headers=h("dg"), json={"decision": "vise"}).status_code == 200
    assert len(c.get("/api/missions", headers=h("c1")).json()) == 1
    ligne = next(l for l in c.get("/api/dashboard/resume-client", headers=h("c1")).json()["lignes"] if l["rubrique"] == "Missions")
    assert ligne["attente"] == 1 and ligne["valides"] == 1
    # Suppression réservée à la direction
    assert c.delete(f"/api/missions/{faite.json()['id']}", headers=h("agent")).status_code == 403


def test_voir_en_tant_que(env):
    c, brut = env
    assert c.post(f"/api/voir-en-tant-que/{U['c1']['id']}", headers=h("agent")).status_code == 403
    r = c.post(f"/api/voir-en-tant-que/{U['c1']['id']}", headers=h("dg"))
    assert r.status_code == 200, r.text
    comme = {"Authorization": "Bearer " + r.json()["access_token"]}
    assert c.get("/api/voir-en-tant-que/etat", headers=comme).json()["ro"] is True
    assert c.post(f"/api/voir-en-tant-que/{U['c2']['id']}", headers=comme).status_code == 403
    # Comme l'agent : lecture seule, puis action après avoir décoché
    r = c.post(f"/api/voir-en-tant-que/{U['agent']['id']}", headers=h("dg")).json()
    comme = {"Authorization": "Bearer " + r["access_token"]}
    assert c.post("/api/missions", headers=comme, json=mission("c1")).status_code == 403
    assert c.post("/api/voir-en-tant-que/mode", headers=comme, json={"ro": False}).status_code == 200
    assert c.post("/api/missions", headers=comme, json=mission("c1")).status_code == 200
    journal = c.get("/api/voir-en-tant-que/journal", headers=h("dg")).json()["items"]
    assert any(a["refus"] for s in journal for a in s["actions"])
    assert c.post("/api/voir-en-tant-que/fin", headers=comme).status_code == 200
    assert c.get("/api/missions", headers=comme).status_code == 401

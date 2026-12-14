"""Lot 123 — un paiement reçu est annoncé au DG tant qu'il ne l'a pas VU, même si son SMS est arrivé chez SAWALI (ou a été associé à ALBARKA) après sa date."""
import asyncio
import time
from datetime import datetime, timedelta, timezone

from tests.test_lot117_infos_connexion import env, _inserer  # noqa: F401 — même environnement d'essai que le lot 117 (il règle aussi les variables d'essai)
import albarka_infos_connexion as ic  # noqa: E402

DG = {"X-User": "dg"}


def _il_y_a(jours: float) -> str:
    return (datetime.now(timezone.utc) - timedelta(days=jours)).isoformat()


def _releve(monkeypatch, transactions):
    """Relevé SAWALI déjà en mémoire (aucun appel réseau)."""
    monkeypatch.setitem(ic._cache, "transactions", transactions)
    monkeypatch.setitem(ic._cache, "etat", "ok")
    monkeypatch.setitem(ic._cache, "le", time.monotonic())


def _paiements(env):
    return [p["id"] for p in env.get("/api/me/infos-connexion", headers=DG).json()["paiements"]]


def test_logique_pure_non_vus_et_anciennete():
    maintenant = datetime.now(timezone.utc)
    t = [{"id": "a", "recu_le": _il_y_a(5), "montant": 145000}, {"id": "b", "recu_le": _il_y_a(1), "montant": 1000},
         {"id": "c", "recu_le": _il_y_a(40), "montant": 500}, {"recu_le": _il_y_a(5), "montant": 700}]
    depuis = maintenant - timedelta(days=2)
    # ancienne règle (sans liste des vus) : la date seule
    assert [p["id"] for p in ic.paiements_nouveaux(t, depuis)] == ["b"]
    # nouvelle règle : « a » (5 jours, jamais vu) est annoncé ; « b » déjà vu ne l'est plus ; « c » est trop ancien ; sans identifiant = date
    assert [p["id"] for p in ic.paiements_nouveaux(t, depuis, {"b"}, maintenant - timedelta(days=30))] == ["a"]


def test_paiement_arrive_apres_la_lecture_du_dg_mais_date_d_avant_est_annonce(env, monkeypatch):
    # Le DG a lu hier (« J'ai compris ») ; un SMS daté d'il y a 5 jours n'arrive chez SAWALI qu'aujourd'hui (cas du 09/12/2026)
    _releve(monkeypatch, [{"id": "vu", "recu_le": _il_y_a(6), "montant": 2000}])
    assert _paiements(env) == ["vu"]
    r = env.get("/api/me/infos-connexion", headers=DG).json()
    assert env.post("/api/me/infos-connexion/ack", json={"jusqu_a": r["jusqu_a"], "paiements": ["vu"]}, headers=DG).status_code == 200
    assert _paiements(env) == []
    _releve(monkeypatch, [{"id": "vu", "recu_le": _il_y_a(6), "montant": 2000}, {"id": "tardif", "recu_le": _il_y_a(5), "montant": 145000}])
    assert _paiements(env) == ["tardif"]


def test_seuls_les_paiements_affiches_sont_marques_vus_et_jamais_un_identifiant_invente(env, monkeypatch):
    _releve(monkeypatch, [{"id": "p1", "recu_le": _il_y_a(2), "montant": 100}, {"id": "p2", "recu_le": _il_y_a(1), "montant": 200}])
    r = env.get("/api/me/infos-connexion", headers=DG).json()
    env.post("/api/me/infos-connexion/ack", json={"jusqu_a": r["jusqu_a"], "paiements": ["p1", "inventé"]}, headers=DG)
    assert _paiements(env) == ["p2"]                                    # p2 n'était pas dans l'acquittement : il reste à annoncer
    marque = asyncio.run(env.db.user_view_marks.find_one({"page": ic.PAGE_PAIEMENTS}))
    assert marque["paiements_vus"] == ["p1"]


def test_ancienne_page_sans_identifiants_garde_le_repere_de_la_date(env, monkeypatch):
    _releve(monkeypatch, [{"id": "p1", "recu_le": _il_y_a(2), "montant": 100}])
    r = env.get("/api/me/infos-connexion", headers=DG).json()
    env.post("/api/me/infos-connexion/ack", json={"jusqu_a": r["jusqu_a"]}, headers=DG)
    assert _paiements(env) == []


def test_dg_deja_lecteur_avant_le_lot_123_revoit_les_paiements_des_30_jours(env, monkeypatch):
    # Marque d'avant le lot 123 (date seule, aucun identifiant) : le paiement manqué, daté d'avant cette lecture, est enfin annoncé
    _inserer(env, "user_view_marks", {"user_id": "u-dg", "page": ic.PAGE_PAIEMENTS, "seen_at": _il_y_a(3)})
    _releve(monkeypatch, [{"id": "manque", "recu_le": _il_y_a(5), "montant": 145000}, {"id": "vieux", "recu_le": _il_y_a(45), "montant": 10}])
    assert _paiements(env) == ["manque"]

"""Lot 124 — CONFIGURATEUR DE COÛTS des missions de suivi sur le terrain (demande du propriétaire, 15/12/2026).

Chiffrage du projet « agents en mission : scan des pièces comptables, rapports automatiques ». Ce n'est QUE le devis :
aucune des fonctions du projet n'est mise en service par ce lot.

  GET  /api/admin/configurateur-couts                  configuration + montants calculés
  PUT  /api/admin/configurateur-couts                  enregistrer (marge, nombre de mois, lignes)
  POST /api/admin/configurateur-couts/reinitialiser    revenir au chiffrage de départ
  GET  /api/admin/configurateur-couts/page             page HTML à imprimer (?version=interne | client)

RUBRIQUES d'une ligne : catégorie, intitulé, quantité, prix de revient (unitaire), coût.
FORMULE (donnée par le propriétaire) :  Coût = Prix de revient × (1 + marge / 100).
Le TOTAL d'une ligne = quantité × coût. Une ligne est « unique » (investissement de départ) ou « mensuelle » (récurrent).

DROITS (lot 125, demande du propriétaire du 15/12/2026 : « visible que du super admin et du DG ») :
  - compte administrateur du portail (super admin) : accès COMPLET (saisie, marge, prix de revient, deux impressions) ;
  - DG du cabinet : CONSULTATION seulement — il ne voit que le PRIX TOTAL de chaque ligne et les totaux (lot 126), à
    l'écran comme à l'impression ; le serveur ne lui envoie NI le prix de revient, NI la marge, NI le coût unitaire (ils sont retirés de la réponse, pas seulement masqués à l'écran) ;
  - tout autre compte (superviseur, direction, personnel, client) : refusé.
  Lot 127 : depuis le PORTAIL (menu), le super admin voit exactement la vue du DG (`?vue=consultation`), sans avoir à
  se connecter avec le compte du DG ; la saisie se fait dans Paramètres → « Configurateur de coûts ».
La page à imprimer « version client » ne montre ni le prix de revient ni la marge.

HYPOTHÈSES CHIFFRÉES (lot 128, demande du propriétaire du 15/12/2026 : « que le DG puisse configurer le nombre d'agents
et de pièces depuis ce bloc pour en voir l'impact sur les coûts ») :
  - le chiffrage garde `agents`, `clients` et `pieces` (pièces par mois) ;
  - chaque ligne dit comment sa quantité est comptée (`base`) : « fixe » (quantité telle quelle), « agent » (quantité PAR
    agent) ou « pieces » (quantité POUR 1 000 pièces par mois). Quantité retenue = quantité × 1, × agents, ou × pièces / 1 000 ;
  - le DG (et le super admin depuis le portail) règle durée, agents et pièces : c'est une SIMULATION, recalculée par le
    serveur (`?agents=&pieces=&mois=`) et jamais enregistrée. Seul le super admin enregistre, dans Paramètres.

SCÉNARIOS (lot 129, demande du propriétaire du 15/12/2026 : « des onglets donc 3 scénarios, 3 maximum, chacun avec sa
configuration et ses coûts ; au départ tous les mêmes ») :
  - l'enregistrement garde `scenarios` : 3 chiffrages complets et indépendants (nom, marge, durée, hypothèses, lignes) ;
  - toutes les routes prennent `?scenario=1|2|3` (1 par défaut) ; un chiffrage d'avant le lot 129 est recopié dans les 3 ;
  - le DG règle aussi le nombre de CLIENTS ; une ligne peut être comptée « par client » (base `client`).

RÉGLAGES DU DG ENREGISTRÉS (lot 130, demande du propriétaire du 15/12/2026 : « Enregistrer ses réglages ») :
  PUT /api/admin/configurateur-couts/hypotheses?scenario=   durée, agents, clients, pièces du scénario — DG et super admin.
  Seules ces 4 valeurs sont écrites ; lignes, marge et prix restent au super admin (Paramètres).

CATÉGORIES (lot 131, demande du propriétaire du 15/12/2026 : « permettre au super-admin de gérer les catégories ») :
  une seule liste, commune aux 3 scénarios = catégories enregistrées (`categories`) + celles déjà portées par une ligne.
  POST   /api/admin/configurateur-couts/categories          créer            {nom}
  PUT    /api/admin/configurateur-couts/categories          renommer         {ancien, nom} (les lignes des 3 scénarios suivent)
  DELETE /api/admin/configurateur-couts/categories?nom=     supprimer        (refusé tant qu'une ligne la porte)
  Super admin uniquement.

Pour un développeur WinDev : un seul enregistrement dans la collection `configurateur_couts` (comme un fichier de
paramètres à une ligne) ; les montants ne sont JAMAIS stockés, ils sont recalculés à chaque lecture.
"""
from __future__ import annotations

import html
import json
import uuid
from datetime import datetime, timezone
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field

from albarka_auth import get_current_user
from albarka_models import is_admin_account
from db import db

router = APIRouter(prefix="/admin/configurateur-couts", tags=["Configurateur de coûts"])

IDENTIFIANT = "missions_terrain"                       # un seul chiffrage pour l'instant
PERIODICITES = ("unique", "mensuel")                   # investissement de départ / récurrent chaque mois
TITRES_PERIODICITE = {"unique": "Investissement initial", "mensuel": "Coûts récurrents, par mois"}
LIGNES_MAX = 200
AGENTS_MAX, PIECES_MAX = 1000, 10_000_000              # bornes des hypothèses (saisie et simulation)


# ───────────────────────── Chiffrage de départ ─────────────────────────

BASES = ("fixe", "agent", "client", "pieces")                    # lot 128 : comment la quantité d'une ligne est comptée
LIBELLES_BASE = {"fixe": "", "agent": "par agent", "client": "par client", "pieces": "pour 1 000 pièces par mois"}
SCENARIOS_MAX = 3                                      # lot 129 : trois scénarios, chacun avec son chiffrage
AGENTS_DEPART, CLIENTS_DEPART, PIECES_DEPART = 3, 60, 3000


def _ligne(categorie: str, intitule: str, quantite: float, prix_revient: float, periodicite: str, base: str = "fixe") -> Dict[str, Any]:
    return {"id": uuid.uuid4().hex[:12], "categorie": categorie, "intitule": intitule, "quantite": quantite,
            "prix_revient": prix_revient, "periodicite": periodicite, "base": base}


# Lignes du chiffrage de départ du lot 124 (quantités figées pour 3 agents) : sert UNIQUEMENT à reconnaître un chiffrage
# resté tel quel, pour le remplacer par celui du lot 128 (quantités par agent et par pièces). Voir `mettre_a_niveau`.
_LIGNES_LOT_124 = {
    ("Scanner portable à chargeur, recto verso", 3, 300000), ("Ordinateur portable (16 Go, SSD, Windows Pro)", 3, 450000),
    ("Routeur 4G de poche", 3, 30000), ("Batterie externe pour le portable", 3, 50000),
    ("Sacoche renforcée, câbles, multiprise", 3, 25000), ("Clé chiffrée de secours", 3, 20000),
    ("Formation des agents et imprévus", 1, 275000), ("Forfait Internet mobile", 3, 15000),
    ("MongoDB Atlas (formule avec sauvegardes)", 1, 35000), ("Render (serveur et traitement en arrière-plan)", 1, 18000),
    ("Stockage des pièces (Cloudflare R2)", 1, 1000), ("Lecture des pièces et rapports", 1, 40000), ("WhatsApp et e-mail", 1, 5000),
}


def texte_hypotheses(agents: Any, clients: Any, pieces: Any) -> str:
    """Phrase d'hypothèses rappelée en tête de page, écrite à partir des nombres (jamais saisie à la main)."""
    morceaux = [f"{_fr(agents)} agent{'s' if _nombre(agents) > 1 else ''}"]
    if _nombre(clients) > 0:
        morceaux.append(f"{_fr(clients)} client{'s' if _nombre(clients) > 1 else ''}")
    morceaux.append(f"environ {_fr(pieces)} pièces par mois")
    return ", ".join(morceaux)


def configuration_par_defaut() -> Dict[str, Any]:
    """Chiffrage de départ : 3 agents, 60 clients, environ 3 000 pièces par mois (ordres de grandeur du 15/12/2026).

    Lot 128 : le matériel et le forfait Internet sont comptés PAR AGENT ; la lecture des pièces par l'IA et leur stockage
    sont comptés POUR 1 000 PIÈCES par mois. Changer le nombre d'agents ou de pièces change donc les coûts.
    """
    return {
        "id": IDENTIFIANT,
        "titre": "Missions de suivi sur le terrain — scan des pièces comptables et rapports automatiques",
        "agents": AGENTS_DEPART, "clients": CLIENTS_DEPART, "pieces": PIECES_DEPART,
        "hypotheses": texte_hypotheses(AGENTS_DEPART, CLIENTS_DEPART, PIECES_DEPART),
        "marge": 0.0,           # en pourcentage ; 0 = coût égal au prix de revient
        "mois": 12,             # durée retenue pour le coût global
        "lignes": [
            _ligne("Matériel de terrain", "Scanner portable à chargeur, recto verso", 1, 300000, "unique", "agent"),
            _ligne("Matériel de terrain", "Ordinateur portable (16 Go, SSD, Windows Pro)", 1, 450000, "unique", "agent"),
            _ligne("Matériel de terrain", "Routeur 4G de poche", 1, 30000, "unique", "agent"),
            _ligne("Matériel de terrain", "Batterie externe pour le portable", 1, 50000, "unique", "agent"),
            _ligne("Matériel de terrain", "Sacoche renforcée, câbles, multiprise", 1, 25000, "unique", "agent"),
            _ligne("Matériel de terrain", "Clé chiffrée de secours", 1, 20000, "unique", "agent"),
            _ligne("Mise en service", "Formation des agents et imprévus", 1, 275000, "unique"),
            _ligne("Connexion", "Forfait Internet mobile", 1, 15000, "mensuel", "agent"),
            _ligne("Hébergement", "MongoDB Atlas (formule avec sauvegardes)", 1, 35000, "mensuel"),
            _ligne("Hébergement", "Render (serveur et traitement en arrière-plan)", 1, 18000, "mensuel"),
            _ligne("Hébergement", "Stockage des pièces (Cloudflare R2)", 1, 400, "mensuel", "pieces"),
            _ligne("Intelligence artificielle", "Lecture des pièces et rapports", 1, 13500, "mensuel", "pieces"),
            _ligne("Messagerie", "WhatsApp et e-mail", 1, 5000, "mensuel"),
        ],
    }


def mettre_a_niveau(config: Dict[str, Any]) -> bool:
    """Chiffrage enregistré AVANT le lot 128 (sans nombre d'agents) : le complète sur place. Renvoie True s'il a changé.

    - lignes restées celles du lot 124 : remplacées par celles du lot 128 (par agent, par pièces) ; marge et durée gardées ;
    - lignes déjà retouchées par le super admin : gardées telles quelles, en quantité « fixe » (à lui de choisir la base).
    """
    if "agents" in config:
        return False
    config.update({"agents": AGENTS_DEPART, "clients": CLIENTS_DEPART, "pieces": PIECES_DEPART})
    actuelles = {(x.get("intitule"), x.get("quantite"), x.get("prix_revient")) for x in config.get("lignes") or []}
    if actuelles == _LIGNES_LOT_124:
        config["lignes"] = configuration_par_defaut()["lignes"]
    else:
        for x in config.get("lignes") or []:
            x.setdefault("base", "fixe")
    config["hypotheses"] = texte_hypotheses(config["agents"], config["clients"], config["pieces"])
    return True


# ───────────────────────── Fonctions pures (testées) ─────────────────────────

def _nombre(valeur: Any) -> Decimal:
    """Nombre lu sans erreur d'arrondi binaire ; une valeur illisible vaut 0."""
    try:
        return Decimal(str(valeur if valeur is not None else 0))
    except Exception:  # noqa: BLE001
        return Decimal(0)


def _arrondi(valeur: Decimal) -> int:
    """Arrondi au franc (le FCFA n'a pas de centimes), 0,5 vers le haut."""
    return int(valeur.quantize(Decimal(1), rounding=ROUND_HALF_UP))


def cout(prix_revient: Any, marge: Any) -> int:
    """FORMULE du propriétaire : Coût = Prix de revient × (1 + marge / 100), arrondi au franc."""
    return _arrondi(_nombre(prix_revient) * (Decimal(1) + _nombre(marge) / Decimal(100)))


def calculer(config: Dict[str, Any]) -> Dict[str, Any]:
    """Montants du chiffrage : chaque ligne reçoit son coût et son total (quantité × coût) ; totaux par section et coût global.

    Les lignes sont rangées par section (unique puis mensuel), puis par catégorie et intitulé.
    """
    marge = float(_nombre(config.get("marge")))
    mois = max(1, int(_nombre(config.get("mois") or 12)))
    # Lot 128 : facteur de chaque base — 1, nombre d'agents, ou pièces par mois / 1 000
    agents = _nombre(config.get("agents") if config.get("agents") is not None else AGENTS_DEPART)
    pieces = _nombre(config.get("pieces") if config.get("pieces") is not None else PIECES_DEPART)
    clients = _nombre(config.get("clients") if config.get("clients") is not None else CLIENTS_DEPART)
    facteurs = {"fixe": Decimal(1), "agent": agents, "client": clients, "pieces": pieces / Decimal(1000)}
    sections = []
    for periodicite in PERIODICITES:
        lignes = []
        for brut in config.get("lignes") or []:
            if (brut.get("periodicite") or "unique") != periodicite:
                continue
            c = cout(brut.get("prix_revient"), marge)
            base = brut.get("base") if brut.get("base") in BASES else "fixe"
            quantite = _nombre(brut.get("quantite")) * facteurs[base]          # quantité RETENUE
            lignes.append({**brut, "base": base, "quantite_retenue": float(quantite.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)),
                           "cout": c, "total": _arrondi(quantite * c),
                           "total_revient": _arrondi(quantite * _nombre(brut.get("prix_revient")))})
        lignes.sort(key=lambda x: (str(x.get("categorie") or "").lower(), str(x.get("intitule") or "").lower()))
        sections.append({"periodicite": periodicite, "titre": TITRES_PERIODICITE[periodicite], "lignes": lignes,
                         "total": sum(x["total"] for x in lignes), "total_revient": sum(x["total_revient"] for x in lignes)})
    initial, mensuel = sections[0], sections[1]
    return {
        "marge": marge, "mois": mois, "agents": float(agents), "clients": float(clients), "pieces": float(pieces), "sections": sections,
        "global": {
            "initial": initial["total"], "mensuel": mensuel["total"], "recurrent": mensuel["total"] * mois,
            "total": initial["total"] + mensuel["total"] * mois,
            # mêmes sommes au prix de revient, pour connaître la marge dégagée (jamais montrées au client)
            "total_revient": initial["total_revient"] + mensuel["total_revient"] * mois,
        },
    }


def _fr(nombre: Any) -> str:
    """12345.5 → « 12 345,5 » ; un entier reste sans décimale."""
    d = _nombre(nombre)
    texte = f"{d:,.2f}".replace(",", " ").replace(".", ",")
    return texte[:-3] if texte.endswith(",00") else texte.rstrip("0")


def page_html(config: Dict[str, Any], version: str = "interne", maintenant: Optional[datetime] = None) -> str:
    """Page autonome à imprimer. « interne » : prix de revient et marge visibles ; « client » : coût et total ;
    « total » (DG, lot 126) : seulement le prix total de chaque ligne."""
    interne = version == "interne"
    avec_cout = version != "total"          # colonne « Coût » (unitaire) : absente de la page du DG
    colonnes = 4 + int(interne) + int(avec_cout)
    r = calculer(config)
    e = html.escape
    quand = (maintenant or datetime.now(timezone.utc)).strftime("%d/%m/%Y %H:%M")
    blocs = []
    for s in r["sections"]:
        corps = "".join(
            f"<tr><td>{e(str(x.get('categorie') or ''))}</td><td>{e(str(x.get('intitule') or ''))}</td>"
            f"<td class='n'>{_fr(x['quantite_retenue'])}</td>"
            + (f"<td class='n'>{_fr(x.get('prix_revient'))}</td>" if interne else "")
            + (f"<td class='n'>{_fr(x['cout'])}</td>" if avec_cout else "")
            + f"<td class='n'>{_fr(x['total'])}</td></tr>"
            for x in s["lignes"]) or f"<tr><td colspan='{colonnes}' class='vide'>Aucune ligne</td></tr>"
        blocs.append(
            f"<h2>{e(s['titre'])}</h2><table><thead><tr><th>Catégorie</th><th>Intitulé</th><th class='n'>Quantité</th>"
            + ("<th class='n'>Prix de revient</th>" if interne else "")
            + ("<th class='n'>Coût</th>" if avec_cout else "")
            + "<th class='n'>Prix total</th></tr></thead>"
            f"<tbody>{corps}</tbody><tfoot><tr><td colspan='{colonnes - 1}'>Total — {e(s['titre'].lower())}</td>"
            f"<td class='n'>{_fr(s['total'])}</td></tr></tfoot></table>")
    g = r["global"]
    blocs.append(
        "<h2>Coût global</h2><table><tbody>"
        f"<tr><td>Investissement initial</td><td class='n'>{_fr(g['initial'])}</td></tr>"
        f"<tr><td>Récurrent sur {r['mois']} mois ({_fr(g['mensuel'])} par mois)</td><td class='n'>{_fr(g['recurrent'])}</td></tr>"
        f"</tbody><tfoot><tr><td>Coût global sur {r['mois']} mois</td><td class='n'>{_fr(g['total'])}</td></tr></tfoot></table>")
    marge = (f"<p class='note'>Version interne — marge appliquée : {_fr(r['marge'])} % · Coût = Prix de revient × (1 + marge / 100) · "
             f"total au prix de revient : {_fr(g['total_revient'])} FCFA</p>") if interne else ""
    return f"""<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><title>{e(str(config.get('titre') or 'Configurateur de coûts'))}</title>
<style>
  body {{ font-family: "Segoe UI", Arial, sans-serif; color: #0f172a; margin: 24px; font-size: 13px; }}
  h1 {{ font-size: 19px; color: #0F6B4A; margin: 0 0 4px; }}
  h2 {{ font-size: 15px; color: #0F6B4A; margin: 22px 0 6px; }}
  p {{ margin: 2px 0; }} .note {{ color: #475569; }}
  table {{ border-collapse: collapse; width: 100%; }}
  th, td {{ border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }}
  thead th {{ background: #ecfdf5; color: #064e3b; }}
  tfoot td {{ background: #fff7ed; font-weight: 700; }}
  .n {{ text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }}
  .vide {{ text-align: center; color: #64748b; }}
  button {{ margin: 14px 0; padding: 8px 14px; border: 1px solid #0F6B4A; background: #0F6B4A; color: #fff; border-radius: 6px; cursor: pointer; }}
  @media print {{ button {{ display: none; }} body {{ margin: 0; }} tr {{ page-break-inside: avoid; }} }}
</style></head><body>
<h1>{e(str(config.get('titre') or 'Configurateur de coûts'))}</h1>
{f"<p><b>{e(str(config['nom']))}</b></p>" if config.get('nom') else ""}
<p class="note">Hypothèses : {e(texte_hypotheses(r['agents'], r['clients'], r['pieces']))} · durée : {r['mois']} mois · montants en FCFA · édité le {quand} (UTC)</p>
{marge}
<button onclick="window.print()">Imprimer</button>
{''.join(blocs)}
</body></html>"""


# ───────────────────────── Accès aux données ─────────────────────────

async def require_admin_portail(user: dict = Depends(get_current_user)) -> dict:
    """Saisie réservée au compte administrateur du portail (super admin) : lui seul règle le prix de revient et la marge."""
    if not is_admin_account(user):
        raise HTTPException(status_code=403, detail="Action réservée à l'administrateur du portail")
    return user


def niveau_acces(user: dict) -> str:
    """Niveau d'accès au module : « complet » (super admin), « consultation » (DG), ou chaîne vide (aucun accès)."""
    if is_admin_account(user):
        return "complet"
    if "dg" in (user.get("roles") or []):
        return "consultation"
    return ""


async def require_lecture(user: dict = Depends(get_current_user)) -> dict:
    """Lecture du module : super admin et DG uniquement (lot 125)."""
    if not niveau_acces(user):
        raise HTTPException(status_code=403, detail="Module réservé à l'administrateur du portail et au DG")
    return user


def _scenario(config: Dict[str, Any], numero: int) -> Dict[str, Any]:
    """Copie indépendante d'un chiffrage pour le scénario `numero` (ses lignes ne sont partagées avec aucun autre)."""
    copie = {k: v for k, v in config.items() if k not in ("_id", "id", "scenarios")}
    copie["lignes"] = [dict(x) for x in config.get("lignes") or []]
    copie.setdefault("nom", f"Scénario {numero}")
    return copie


async def lire_tout() -> List[Dict[str, Any]]:
    """Les 3 scénarios enregistrés. Première lecture : 3 fois le chiffrage de départ. Chiffrage d'avant le lot 129
    (un seul) : mis à niveau (lot 128) puis recopié dans les 3 scénarios — « au départ tous les mêmes »."""
    doc = await db.configurateur_couts.find_one({"id": IDENTIFIANT}, {"_id": 0})
    if doc and isinstance(doc.get("scenarios"), list) and len(doc["scenarios"]) == SCENARIOS_MAX:
        return doc["scenarios"]
    base = doc or configuration_par_defaut()
    mettre_a_niveau(base)
    scenarios = [_scenario(base, n) for n in range(1, SCENARIOS_MAX + 1)]
    await db.configurateur_couts.replace_one({"id": IDENTIFIANT}, {"id": IDENTIFIANT, "scenarios": scenarios,
                                                                    "categories": (doc or {}).get("categories") or []}, upsert=True)
    return scenarios


async def lire(scenario: int = 1) -> Dict[str, Any]:
    """Chiffrage du scénario demandé (1 à 3)."""
    return (await lire_tout())[scenario - 1]


async def ecrire(scenario: int, config: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Remplace UN scénario, sans toucher aux deux autres. Renvoie les 3 scénarios."""
    scenarios = await lire_tout()
    scenarios[scenario - 1] = config
    await db.configurateur_couts.update_one({"id": IDENTIFIANT}, {"$set": {f"scenarios.{scenario - 1}": config}})
    return scenarios


def _onglets(scenarios: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Onglets de la page : numéro et nom de chaque scénario."""
    return [{"numero": n, "nom": x.get("nom") or f"Scénario {n}"} for n, x in enumerate(scenarios, start=1)]


def simuler(config: Dict[str, Any], agents: Optional[int], pieces: Optional[int], mois: Optional[int],
            clients: Optional[int] = None) -> Dict[str, Any]:
    """Copie du chiffrage avec les hypothèses essayées à l'écran (lots 128 et 129). Rien n'est enregistré."""
    essai = dict(config)
    for cle, valeur in (("agents", agents), ("pieces", pieces), ("mois", mois), ("clients", clients)):
        if valeur is not None:
            essai[cle] = valeur
    return essai


def _vue(config: Dict[str, Any]) -> Dict[str, Any]:
    """Ce que la page reçoit : la configuration et ses montants calculés (les catégories sont ajoutées par la route)."""
    return {"acces": "complet", "configuration": config, "calcul": calculer(config)}


# ───────────────────────── Catégories (lot 131) ─────────────────────────

def _cle(nom: Any) -> str:
    """Clé de comparaison d'une catégorie : sans espaces autour, sans tenir compte des majuscules."""
    return str(nom or "").strip().lower()


def liste_categories(enregistrees: List[str], scenarios: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Liste gérée par le super admin : catégories enregistrées + celles portées par une ligne (jamais de doublon),
    triée, avec le nombre de lignes qui portent chacune dans les 3 scénarios (une catégorie utilisée ne se supprime pas)."""
    noms: Dict[str, str] = {}
    usage: Dict[str, int] = {}
    for nom in enregistrees or []:
        if _cle(nom):
            noms.setdefault(_cle(nom), str(nom).strip())
    for config in scenarios:
        for ligne in config.get("lignes") or []:
            cle = _cle(ligne.get("categorie"))
            if cle:
                noms.setdefault(cle, str(ligne.get("categorie")).strip())
                usage[cle] = usage.get(cle, 0) + 1
    return [{"nom": noms[c], "lignes": usage.get(c, 0)} for c in sorted(noms)]


async def lire_categories(scenarios: Optional[List[Dict[str, Any]]] = None) -> List[Dict[str, Any]]:
    """Catégories du configurateur (les scénarios déjà lus peuvent être passés pour éviter une seconde lecture)."""
    if scenarios is None:
        scenarios = await lire_tout()
    doc = await db.configurateur_couts.find_one({"id": IDENTIFIANT}, {"_id": 0, "categories": 1})
    return liste_categories((doc or {}).get("categories") or [], scenarios)


def _vue_consultation(config: Dict[str, Any]) -> Dict[str, Any]:
    """Ce que reçoit le DG : le prix total de chaque ligne et les totaux. Le prix de revient, la marge, le coût unitaire
    et les sommes au prix de revient sont RETIRÉS ici, côté serveur : ils ne quittent jamais le serveur pour ce compte."""
    calcul = calculer(config)
    sections = [{"periodicite": s["periodicite"], "titre": s["titre"], "total": s["total"],
                 "lignes": [{"id": x.get("id"), "categorie": x.get("categorie"), "intitule": x.get("intitule"),
                             "quantite": x["quantite_retenue"], "total": x["total"]} for x in s["lignes"]]}
                for s in calcul["sections"]]
    cumul = {k: calcul["global"][k] for k in ("initial", "mensuel", "recurrent", "total")}
    return {"acces": "consultation",
            # Lot 128 : durée, agents et pièces — les trois réglages que le DG peut essayer
            "configuration": {"titre": config.get("titre"), "nom": config.get("nom") or "", "mois": calcul["mois"], "agents": int(calcul["agents"]),
                              "clients": int(calcul["clients"]), "pieces": int(calcul["pieces"])},
            "calcul": {"mois": calcul["mois"], "sections": sections, "global": cumul}, "categories": []}


# ───────────────────────── Routes ─────────────────────────

class LigneCorps(BaseModel):
    id: Optional[str] = Field(default=None, max_length=40)
    categorie: str = Field(min_length=1, max_length=60)
    intitule: str = Field(min_length=1, max_length=160)
    quantite: float = Field(ge=0, le=1_000_000)
    prix_revient: float = Field(ge=0, le=10_000_000_000)
    periodicite: str = "unique"
    base: str = "fixe"


class ConfigurationCorps(BaseModel):
    titre: str = Field(min_length=1, max_length=200)
    nom: str = Field(default="", max_length=40)          # nom du scénario (onglet)
    agents: int = Field(default=AGENTS_DEPART, ge=1, le=AGENTS_MAX)
    clients: int = Field(default=CLIENTS_DEPART, ge=0, le=1_000_000)
    pieces: int = Field(default=PIECES_DEPART, ge=0, le=PIECES_MAX)
    marge: float = Field(ge=0, le=1000)
    mois: int = Field(ge=1, le=120)
    lignes: List[LigneCorps] = Field(max_length=LIGNES_MAX)


NumeroScenario = Query(default=1, ge=1, le=SCENARIOS_MAX)


@router.get("")
async def obtenir(vue: str = "", scenario: int = NumeroScenario,
                  agents: Optional[int] = Query(default=None, ge=1, le=AGENTS_MAX),
                  clients: Optional[int] = Query(default=None, ge=0, le=1_000_000),
                  pieces: Optional[int] = Query(default=None, ge=0, le=PIECES_MAX),
                  mois: Optional[int] = Query(default=None, ge=1, le=120), user: dict = Depends(require_lecture)):
    """`?scenario=` (lot 129) : l'un des 3 scénarios. `?vue=consultation` (lot 127) : le super admin reçoit la même vue
    que le DG. `?agents=&clients=&pieces=&mois=` (lots 128 et 129) : simulation de la consultation, jamais enregistrée."""
    scenarios = await lire_tout()
    config = scenarios[scenario - 1]
    complet = niveau_acces(user) == "complet" and vue != "consultation"
    if not complet:
        return {**_vue_consultation(simuler(config, agents, pieces, mois, clients)), "scenario": scenario, "scenarios": _onglets(scenarios)}
    return {**_vue(config), "categories": await lire_categories(scenarios), "scenario": scenario, "scenarios": _onglets(scenarios)}


def resume_graphique(scenarios: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Lot 133 — les montants que l'onglet « Graphiques » dessine, pour chacun des 3 scénarios : coût initial, récurrent
    par mois, récurrent sur la durée et coût global. Aucun prix de revient ni marge : la même réponse sert au DG."""
    resume = []
    for numero, config in enumerate(scenarios, start=1):
        calcul = calculer(config)
        g = calcul["global"]
        resume.append({"numero": numero, "nom": config.get("nom") or f"Scénario {numero}", "mois": calcul["mois"],
                       "initial": g["initial"], "mensuel": g["mensuel"], "recurrent": g["recurrent"], "total": g["total"]})
    return resume


@router.get("/graphique")
async def graphique(user: dict = Depends(require_lecture)):
    """Coûts ENREGISTRÉS des 3 scénarios (super admin et DG). La page relit cette route toutes les 5 secondes : une seule
    lecture de la base, calcul en mémoire."""
    return {"scenarios": resume_graphique(await lire_tout())}


@router.put("")
async def enregistrer(payload: ConfigurationCorps, scenario: int = NumeroScenario, user: dict = Depends(require_admin_portail)):
    lignes = []
    for ligne in payload.lignes:
        if ligne.periodicite not in PERIODICITES:
            raise HTTPException(status_code=422, detail="Périodicité attendue : unique ou mensuel")
        if ligne.base not in BASES:
            raise HTTPException(status_code=422, detail="Quantité comptée : fixe, agent, client ou pieces")
        lignes.append({"id": ligne.id or uuid.uuid4().hex[:12], "categorie": ligne.categorie.strip(), "intitule": ligne.intitule.strip(),
                       "quantite": ligne.quantite, "prix_revient": ligne.prix_revient, "periodicite": ligne.periodicite, "base": ligne.base})
    config = {"titre": payload.titre.strip(), "nom": payload.nom.strip() or f"Scénario {scenario}", "agents": payload.agents, "clients": payload.clients, "pieces": payload.pieces,
              "hypotheses": texte_hypotheses(payload.agents, payload.clients, payload.pieces), "marge": payload.marge,
              "mois": payload.mois, "lignes": lignes, "modifie_le": datetime.now(timezone.utc).isoformat(),
              "modifie_par": user.get("email") or user.get("id")}
    scenarios = await ecrire(scenario, config)             # ce scénario seulement
    return {**_vue(config), "categories": await lire_categories(scenarios), "scenario": scenario, "scenarios": _onglets(scenarios)}


class HypothesesCorps(BaseModel):
    """Les 4 réglages que le DG peut enregistrer (lot 130) ; rien d'autre n'est accepté."""
    mois: int = Field(ge=1, le=120)
    agents: int = Field(ge=1, le=AGENTS_MAX)
    clients: int = Field(ge=0, le=1_000_000)
    pieces: int = Field(ge=0, le=PIECES_MAX)


@router.put("/hypotheses")
async def enregistrer_hypotheses(payload: HypothesesCorps, scenario: int = NumeroScenario, user: dict = Depends(require_lecture)):
    """Enregistre la durée et les hypothèses d'UN scénario (DG ou super admin). Les lignes, la marge et les prix ne sont
    ni lus ni modifiés ici ; la réponse est la vue de consultation (sans prix de revient ni marge)."""
    scenarios = await lire_tout()
    config = scenarios[scenario - 1]
    champs = {"mois": payload.mois, "agents": payload.agents, "clients": payload.clients, "pieces": payload.pieces,
              "hypotheses": texte_hypotheses(payload.agents, payload.clients, payload.pieces),
              "hypotheses_modifiees_le": datetime.now(timezone.utc).isoformat(),
              "hypotheses_modifiees_par": user.get("email") or user.get("id")}
    config.update(champs)
    # Écriture ciblée : seulement ces champs du scénario (jamais ses lignes ni sa marge)
    await db.configurateur_couts.update_one({"id": IDENTIFIANT}, {"$set": {f"scenarios.{scenario - 1}.{k}": v for k, v in champs.items()}})
    return {**_vue_consultation(config), "scenario": scenario, "scenarios": _onglets(scenarios)}


@router.post("/reinitialiser")
async def reinitialiser(scenario: int = NumeroScenario, user: dict = Depends(require_admin_portail)):
    """Remet CE scénario au chiffrage de départ (ses lignes et sa marge sont remplacées ; les deux autres ne bougent pas)."""
    config = _scenario(configuration_par_defaut(), scenario)
    scenarios = await ecrire(scenario, config)
    return {**_vue(config), "categories": await lire_categories(scenarios), "scenario": scenario, "scenarios": _onglets(scenarios)}


@router.post("/copier")
async def copier(source: int = Query(ge=1, le=SCENARIOS_MAX), cible: int = Query(ge=1, le=SCENARIOS_MAX), user: dict = Depends(require_admin_portail)):
    """Lot 132 — recopie le scénario `source` ENREGISTRÉ dans le scénario `cible` (1 vers 2, 3 vers 1…) : marge, durée,
    hypothèses et lignes de la cible sont remplacées ; la cible garde son NOM (son onglet) ; la source ne bouge pas."""
    if source == cible:
        raise HTTPException(status_code=400, detail="Choisissez un scénario de destination différent du scénario copié")
    scenarios = await lire_tout()
    # Copie indépendante (les lignes ne sont pas partagées), puis le nom de la cible est conservé
    copie = _scenario(scenarios[source - 1], cible)
    copie["nom"] = scenarios[cible - 1].get("nom") or f"Scénario {cible}"
    scenarios = await ecrire(cible, copie)
    return {"source": source, "cible": cible, "scenarios": _onglets(scenarios), "categories": await lire_categories(scenarios)}


class CategorieCorps(BaseModel):
    nom: str = Field(min_length=1, max_length=60)
    ancien: Optional[str] = Field(default=None, max_length=60)      # renommage : nom actuel


@router.post("/categories")
async def creer_categorie(payload: CategorieCorps, user: dict = Depends(require_admin_portail)):
    """Ajoute une catégorie à la liste (elle sera proposée dans la fenêtre d'une ligne)."""
    nom = payload.nom.strip()
    actuelles = await lire_categories()
    if not nom or any(_cle(c["nom"]) == _cle(nom) for c in actuelles):
        raise HTTPException(status_code=409 if nom else 422, detail="Cette catégorie existe déjà" if nom else "Nom obligatoire")
    await db.configurateur_couts.update_one({"id": IDENTIFIANT}, {"$addToSet": {"categories": nom}})
    return {"categories": await lire_categories()}


@router.put("/categories")
async def renommer_categorie(payload: CategorieCorps, user: dict = Depends(require_admin_portail)):
    """Renomme une catégorie : la liste ET toutes les lignes qui la portent, dans les 3 scénarios."""
    nom, ancien = payload.nom.strip(), (payload.ancien or "").strip()
    scenarios = await lire_tout()
    actuelles = await lire_categories(scenarios)
    if not nom or not any(_cle(c["nom"]) == _cle(ancien) for c in actuelles):
        raise HTTPException(status_code=404 if nom else 422, detail="Catégorie introuvable" if nom else "Nom obligatoire")
    if _cle(nom) != _cle(ancien) and any(_cle(c["nom"]) == _cle(nom) for c in actuelles):
        raise HTTPException(status_code=409, detail="Une autre catégorie porte déjà ce nom")
    for config in scenarios:
        for ligne in config.get("lignes") or []:
            if _cle(ligne.get("categorie")) == _cle(ancien):
                ligne["categorie"] = nom
    doc = await db.configurateur_couts.find_one({"id": IDENTIFIANT}, {"_id": 0, "categories": 1})
    enregistrees = [c for c in (doc or {}).get("categories") or [] if _cle(c) != _cle(ancien)] + [nom]
    # Une seule écriture : la liste et les lignes des 3 scénarios changent ensemble
    await db.configurateur_couts.update_one({"id": IDENTIFIANT}, {"$set": {"scenarios": scenarios, "categories": enregistrees}})
    return {"categories": liste_categories(enregistrees, scenarios)}


@router.delete("/categories")
async def supprimer_categorie(nom: str = Query(min_length=1, max_length=60), user: dict = Depends(require_admin_portail)):
    """Retire une catégorie de la liste. Refusé tant qu'une ligne la porte (dans l'un des 3 scénarios)."""
    scenarios = await lire_tout()
    trouvee = next((c for c in await lire_categories(scenarios) if _cle(c["nom"]) == _cle(nom)), None)
    if not trouvee:
        raise HTTPException(status_code=404, detail="Catégorie introuvable")
    if trouvee["lignes"]:
        raise HTTPException(status_code=409, detail=f"Catégorie utilisée par {trouvee['lignes']} ligne(s) : changez d'abord leur catégorie")
    doc = await db.configurateur_couts.find_one({"id": IDENTIFIANT}, {"_id": 0, "categories": 1})
    enregistrees = [c for c in (doc or {}).get("categories") or [] if _cle(c) != _cle(nom)]
    await db.configurateur_couts.update_one({"id": IDENTIFIANT}, {"$set": {"categories": enregistrees}})
    return {"categories": liste_categories(enregistrees, scenarios)}


@router.get("/page")
async def page(version: str = "interne", scenario: int = NumeroScenario,
               agents: Optional[int] = Query(default=None, ge=1, le=AGENTS_MAX),
               clients: Optional[int] = Query(default=None, ge=0, le=1_000_000),
               pieces: Optional[int] = Query(default=None, ge=0, le=PIECES_MAX),
               mois: Optional[int] = Query(default=None, ge=1, le=120), user: dict = Depends(require_lecture)):
    """Page HTML à imprimer : jamais gardée en cache, type non deviné, isolée (bac à sable) ; « allow-modals » permet le bouton Imprimer."""
    if version not in ("interne", "client", "total"):
        raise HTTPException(status_code=422, detail="Version attendue : interne, client ou total")
    # Le DG n'imprime que la version client : la version interne porte le prix de revient et la marge
    if version == "interne" and niveau_acces(user) != "complet":
        raise HTTPException(status_code=403, detail="Version interne réservée à l'administrateur du portail")
    # Lot 126 : la page du DG ne porte que le prix total de chaque ligne (pas de coût unitaire)
    rendu = version if niveau_acces(user) == "complet" else "total"
    config = await lire(scenario)
    # Lot 128 : la page de consultation imprime les hypothèses essayées à l'écran (simulation, rien n'est enregistré)
    if rendu == "total":
        config = simuler(config, agents, pieces, mois, clients)
    return Response(content=page_html(config, rendu), media_type="text/html; charset=utf-8", headers={
        "Content-Disposition": f'inline; filename="albarka-configurateur-couts-{version}.html"',
        "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
        "Content-Security-Policy": "sandbox allow-scripts allow-modals; default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'",
    })


# ───────────────────────── Lot 136 — export et import (fichier commun ALBARKA / SAWALI) ─────────────────────────
# Le fichier exporté est un JSON lisible par les DEUX plateformes : catégories, puis les 3 scénarios avec leurs
# éléments (catégorie, intitulé, quantité, prix de revient, périodicité, base de comptage), marge, durée et hypothèses.
# Il porte les prix de revient et la marge : il est donc réservé au compte qui a la saisie (jamais le DG).

FORMAT_FICHIER = "configurateur-couts"
VERSION_FICHIER = 1


class LigneImport(BaseModel):
    """Un élément du fichier importé (mêmes bornes que la saisie à l'écran)."""
    categorie: str = Field(min_length=1, max_length=60)
    intitule: str = Field(min_length=1, max_length=160)
    quantite: float = Field(default=1, ge=0, le=1_000_000)
    prix_revient: float = Field(default=0, ge=0, le=10_000_000_000)
    periodicite: str = "unique"
    base: str = "fixe"


class ScenarioImport(BaseModel):
    """Un scénario du fichier : son numéro (1 à 3) dit dans quel scénario ses éléments sont importés."""
    numero: int = Field(ge=1, le=SCENARIOS_MAX)
    nom: str = Field(default="", max_length=40)
    marge: Optional[float] = Field(default=None, ge=0, le=1000)
    mois: Optional[int] = Field(default=None, ge=1, le=120)
    agents: Optional[int] = Field(default=None, ge=1, le=AGENTS_MAX)
    clients: Optional[int] = Field(default=None, ge=0, le=1_000_000)
    pieces: Optional[int] = Field(default=None, ge=0, le=PIECES_MAX)
    lignes: List[LigneImport] = Field(default_factory=list, max_length=LIGNES_MAX)


class FichierImport(BaseModel):
    """Le fichier complet, tel que produit par « Exporter » sur ALBARKA ou sur SAWALI."""
    format: str = ""
    version: int = 1
    origine: str = Field(default="", max_length=40)
    categories: List[str] = Field(default_factory=list, max_length=LIGNES_MAX)
    scenarios: List[ScenarioImport] = Field(default_factory=list, max_length=SCENARIOS_MAX)


def fichier_export(origine: str, scenarios: List[Dict[str, Any]], categories: List[str]) -> Dict[str, Any]:
    """Contenu du fichier exporté : rien d'autre que les catégories, les éléments et leurs coûts (aucun identifiant
    interne, aucun nom de compte), pour qu'il se relise tel quel sur l'autre plateforme."""
    return {"format": FORMAT_FICHIER, "version": VERSION_FICHIER, "origine": origine,
            "exporte_le": datetime.now(timezone.utc).isoformat(), "categories": categories,
            "scenarios": [{"numero": n, "nom": s.get("nom") or f"Scénario {n}", "marge": s.get("marge") or 0,
                           "mois": s.get("mois") or 12, "agents": s.get("agents"), "clients": s.get("clients"), "pieces": s.get("pieces"),
                           "lignes": [{"categorie": x.get("categorie") or "", "intitule": x.get("intitule") or "",
                                       "quantite": x.get("quantite") or 0, "prix_revient": x.get("prix_revient") or 0,
                                       "periodicite": x.get("periodicite") or "unique", "base": x.get("base") or "fixe"}
                                      for x in s.get("lignes") or []]}
                          for n, s in enumerate(scenarios, start=1)]}


def fusionner_import(cible: Dict[str, Any], source: ScenarioImport) -> Dict[str, int]:
    """Fusionne dans le scénario `cible` (modifié sur place) les éléments du scénario importé.
    Règle du propriétaire (15/12/2026) : un élément dont l'INTITULÉ existe déjà dans le scénario est MIS À JOUR — son
    intitulé (et son identifiant) sont conservés, ses autres champs (catégorie, quantité, prix de revient, périodicité,
    base de comptage) prennent les valeurs du fichier ; il n'est jamais doublé. Les autres éléments sont ajoutés.
    Marge, durée et hypothèses du scénario sont conservées, sauf s'il était vide : il reprend alors celles du fichier."""
    lignes = cible.setdefault("lignes", [])
    etait_vide = not lignes
    connus = {_cle(x.get("intitule")): x for x in lignes}   # intitulé (sans majuscules ni espaces) → ligne en place
    bilan = {"ajoutees": 0, "mises_a_jour": 0, "inchangees": 0}
    for ligne in source.lignes:
        if ligne.periodicite not in PERIODICITES:
            raise HTTPException(status_code=422, detail=f"« {ligne.intitule} » : périodicité attendue unique ou mensuel")
        if ligne.base not in BASES:
            raise HTTPException(status_code=422, detail=f"« {ligne.intitule} » : quantité comptée fixe, agent, client ou pieces")
        cle = _cle(ligne.intitule)
        valeurs = {"categorie": ligne.categorie.strip(), "quantite": ligne.quantite, "prix_revient": ligne.prix_revient,
                   "periodicite": ligne.periodicite, "base": ligne.base}
        en_place = connus.get(cle)
        if en_place is not None:                            # intitulé déjà présent : on met à jour ses autres champs
            change = any(en_place.get(k) != v for k, v in valeurs.items())
            en_place.update(valeurs)
            bilan["mises_a_jour" if change else "inchangees"] += 1
            continue
        lignes.append(_ligne(ligne.categorie.strip(), ligne.intitule.strip(), ligne.quantite, ligne.prix_revient, ligne.periodicite, ligne.base))
        connus[cle] = lignes[-1]
        bilan["ajoutees"] += 1
    if len(lignes) > LIGNES_MAX:
        raise HTTPException(status_code=422, detail=f"Scénario {source.numero} : plus de {LIGNES_MAX} lignes après l'import")
    if etait_vide:                                          # scénario vide : il reprend les réglages du fichier
        for champ in ("marge", "mois", "agents", "clients", "pieces"):
            if getattr(source, champ) is not None:
                cible[champ] = getattr(source, champ)
        cible["hypotheses"] = texte_hypotheses(cible.get("agents"), cible.get("clients"), cible.get("pieces"))
    return bilan


def controler_fichier(fichier: FichierImport) -> None:
    """Refuse un fichier qui n'est pas un export du configurateur, ou qui nomme deux fois le même scénario."""
    if fichier.format != FORMAT_FICHIER or fichier.version != VERSION_FICHIER:
        raise HTTPException(status_code=422, detail="Ce fichier n'est pas un export du configurateur de coûts")
    numeros = [s.numero for s in fichier.scenarios]
    if len(numeros) != len(set(numeros)):
        raise HTTPException(status_code=422, detail="Le fichier contient deux fois le même scénario")


@router.get("/export")
async def exporter(user: dict = Depends(require_admin_portail)):
    """Fichier d'export : catégories, éléments et coûts des 3 scénarios (une seule lecture des scénarios)."""
    scenarios = await lire_tout()
    categories = [c["nom"] for c in await lire_categories(scenarios)]
    return Response(content=json.dumps(fichier_export("ALBARKA", scenarios, categories), ensure_ascii=False, indent=2),
                    media_type="application/json; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="configurateur-couts-albarka.json"',
                             "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})


@router.post("/import")
async def importer(fichier: FichierImport, scenario: int = NumeroScenario, user: dict = Depends(require_admin_portail)):
    """Importe un fichier exporté d'ALBARKA ou de SAWALI : scénario 1 du fichier vers le scénario 1, etc.
    Un intitulé déjà présent est mis à jour (ses autres champs prennent les valeurs du fichier) ; les éléments nouveaux et les catégories nouvelles sont ajoutés."""
    controler_fichier(fichier)
    scenarios = await lire_tout()
    # Catégories connues AVANT l'import (comparaison sans majuscules ni espaces), pour compter les nouvelles
    connues = {_cle(c["nom"]) for c in await lire_categories(scenarios)}
    bilan = {"ajoutees": 0, "mises_a_jour": 0, "inchangees": 0, "categories": 0}
    for source in fichier.scenarios:
        resultat = fusionner_import(scenarios[source.numero - 1], source)
        for compteur, nombre in resultat.items():
            bilan[compteur] += nombre
    nouvelles: List[str] = []
    for nom in fichier.categories:
        nom = str(nom).strip()[:60]
        if nom and _cle(nom) not in connues:
            connues.add(_cle(nom))
            nouvelles.append(nom)
    bilan["categories"] = len(nouvelles)
    # Une seule écriture : les 3 scénarios fusionnés et les catégories ajoutées
    maj: Dict[str, Any] = {"$set": {"scenarios": scenarios}}
    if nouvelles:
        maj["$addToSet"] = {"categories": {"$each": nouvelles}}
    await db.configurateur_couts.update_one({"id": IDENTIFIANT}, maj)
    config = scenarios[scenario - 1]
    return {**_vue(config), "categories": await lire_categories(scenarios), "scenario": scenario,
            "scenarios": _onglets(scenarios), "import": bilan}

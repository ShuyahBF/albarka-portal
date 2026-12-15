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

Pour un développeur WinDev : un seul enregistrement dans la collection `configurateur_couts` (comme un fichier de
paramètres à une ligne) ; les montants ne sont JAMAIS stockés, ils sont recalculés à chaque lecture.
"""
from __future__ import annotations

import html
import uuid
from datetime import datetime, timezone
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field

from albarka_auth import get_current_user
from albarka_models import is_admin_account
from db import db

router = APIRouter(prefix="/admin/configurateur-couts", tags=["Configurateur de coûts"])

IDENTIFIANT = "missions_terrain"                       # un seul chiffrage pour l'instant
PERIODICITES = ("unique", "mensuel")                   # investissement de départ / récurrent chaque mois
TITRES_PERIODICITE = {"unique": "Investissement initial", "mensuel": "Coûts récurrents, par mois"}
LIGNES_MAX = 200


# ───────────────────────── Chiffrage de départ ─────────────────────────

def _ligne(categorie: str, intitule: str, quantite: float, prix_revient: float, periodicite: str) -> Dict[str, Any]:
    return {"id": uuid.uuid4().hex[:12], "categorie": categorie, "intitule": intitule, "quantite": quantite,
            "prix_revient": prix_revient, "periodicite": periodicite}


def configuration_par_defaut() -> Dict[str, Any]:
    """Chiffrage de départ : 3 agents, 60 clients, environ 3 000 pièces par mois (ordres de grandeur du 15/12/2026)."""
    return {
        "id": IDENTIFIANT,
        "titre": "Missions de suivi sur le terrain — scan des pièces comptables et rapports automatiques",
        "hypotheses": "3 agents, 60 clients, environ 3 000 pièces par mois",
        "marge": 0.0,           # en pourcentage ; 0 = coût égal au prix de revient
        "mois": 12,             # durée retenue pour le coût global
        "lignes": [
            _ligne("Matériel de terrain", "Scanner portable à chargeur, recto verso", 3, 300000, "unique"),
            _ligne("Matériel de terrain", "Ordinateur portable (16 Go, SSD, Windows Pro)", 3, 450000, "unique"),
            _ligne("Matériel de terrain", "Routeur 4G de poche", 3, 30000, "unique"),
            _ligne("Matériel de terrain", "Batterie externe pour le portable", 3, 50000, "unique"),
            _ligne("Matériel de terrain", "Sacoche renforcée, câbles, multiprise", 3, 25000, "unique"),
            _ligne("Matériel de terrain", "Clé chiffrée de secours", 3, 20000, "unique"),
            _ligne("Mise en service", "Formation des agents et imprévus", 1, 275000, "unique"),
            _ligne("Connexion", "Forfait Internet mobile", 3, 15000, "mensuel"),
            _ligne("Hébergement", "MongoDB Atlas (formule avec sauvegardes)", 1, 35000, "mensuel"),
            _ligne("Hébergement", "Render (serveur et traitement en arrière-plan)", 1, 18000, "mensuel"),
            _ligne("Hébergement", "Stockage des pièces (Cloudflare R2)", 1, 1000, "mensuel"),
            _ligne("Intelligence artificielle", "Lecture des pièces et rapports", 1, 40000, "mensuel"),
            _ligne("Messagerie", "WhatsApp et e-mail", 1, 5000, "mensuel"),
        ],
    }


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
    sections = []
    for periodicite in PERIODICITES:
        lignes = []
        for brut in config.get("lignes") or []:
            if (brut.get("periodicite") or "unique") != periodicite:
                continue
            c = cout(brut.get("prix_revient"), marge)
            quantite = _nombre(brut.get("quantite"))
            lignes.append({**brut, "cout": c, "total": _arrondi(quantite * c),
                           "total_revient": _arrondi(quantite * _nombre(brut.get("prix_revient")))})
        lignes.sort(key=lambda x: (str(x.get("categorie") or "").lower(), str(x.get("intitule") or "").lower()))
        sections.append({"periodicite": periodicite, "titre": TITRES_PERIODICITE[periodicite], "lignes": lignes,
                         "total": sum(x["total"] for x in lignes), "total_revient": sum(x["total_revient"] for x in lignes)})
    initial, mensuel = sections[0], sections[1]
    return {
        "marge": marge, "mois": mois, "sections": sections,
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
            f"<td class='n'>{_fr(x.get('quantite'))}</td>"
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
<p class="note">Hypothèses : {e(str(config.get('hypotheses') or '—'))} · montants en FCFA · édité le {quand} (UTC)</p>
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


async def lire() -> Dict[str, Any]:
    """Configuration enregistrée ; à la toute première lecture, le chiffrage de départ est enregistré."""
    config = await db.configurateur_couts.find_one({"id": IDENTIFIANT}, {"_id": 0})
    if not config:
        config = configuration_par_defaut()
        await db.configurateur_couts.insert_one(dict(config))
        config.pop("_id", None)
    return config


def _vue(config: Dict[str, Any]) -> Dict[str, Any]:
    """Ce que la page reçoit : la configuration, ses montants calculés, et les catégories déjà saisies (suggestions)."""
    categories = sorted({str(x.get("categorie") or "").strip() for x in config.get("lignes") or [] if str(x.get("categorie") or "").strip()},
                        key=str.lower)
    return {"acces": "complet", "configuration": config, "calcul": calculer(config), "categories": categories}


def _vue_consultation(config: Dict[str, Any]) -> Dict[str, Any]:
    """Ce que reçoit le DG : le prix total de chaque ligne et les totaux. Le prix de revient, la marge, le coût unitaire
    et les sommes au prix de revient sont RETIRÉS ici, côté serveur : ils ne quittent jamais le serveur pour ce compte."""
    calcul = calculer(config)
    sections = [{"periodicite": s["periodicite"], "titre": s["titre"], "total": s["total"],
                 "lignes": [{"id": x.get("id"), "categorie": x.get("categorie"), "intitule": x.get("intitule"),
                             "quantite": x.get("quantite"), "total": x["total"]} for x in s["lignes"]]}
                for s in calcul["sections"]]
    cumul = {k: calcul["global"][k] for k in ("initial", "mensuel", "recurrent", "total")}
    return {"acces": "consultation",
            "configuration": {"titre": config.get("titre"), "hypotheses": config.get("hypotheses") or "", "mois": calcul["mois"]},
            "calcul": {"mois": calcul["mois"], "sections": sections, "global": cumul}, "categories": []}


# ───────────────────────── Routes ─────────────────────────

class LigneCorps(BaseModel):
    id: Optional[str] = Field(default=None, max_length=40)
    categorie: str = Field(min_length=1, max_length=60)
    intitule: str = Field(min_length=1, max_length=160)
    quantite: float = Field(ge=0, le=1_000_000)
    prix_revient: float = Field(ge=0, le=10_000_000_000)
    periodicite: str = "unique"


class ConfigurationCorps(BaseModel):
    titre: str = Field(min_length=1, max_length=200)
    hypotheses: str = Field(default="", max_length=300)
    marge: float = Field(ge=0, le=1000)
    mois: int = Field(ge=1, le=120)
    lignes: List[LigneCorps] = Field(max_length=LIGNES_MAX)


@router.get("")
async def obtenir(vue: str = "", user: dict = Depends(require_lecture)):
    """`?vue=consultation` (lot 127) : le super admin reçoit la même vue que le DG (écran du portail)."""
    config = await lire()
    complet = niveau_acces(user) == "complet" and vue != "consultation"
    return _vue(config) if complet else _vue_consultation(config)


@router.put("")
async def enregistrer(payload: ConfigurationCorps, user: dict = Depends(require_admin_portail)):
    lignes = []
    for ligne in payload.lignes:
        if ligne.periodicite not in PERIODICITES:
            raise HTTPException(status_code=422, detail="Périodicité attendue : unique ou mensuel")
        lignes.append({"id": ligne.id or uuid.uuid4().hex[:12], "categorie": ligne.categorie.strip(), "intitule": ligne.intitule.strip(),
                       "quantite": ligne.quantite, "prix_revient": ligne.prix_revient, "periodicite": ligne.periodicite})
    config = {"id": IDENTIFIANT, "titre": payload.titre.strip(), "hypotheses": payload.hypotheses.strip(), "marge": payload.marge,
              "mois": payload.mois, "lignes": lignes, "modifie_le": datetime.now(timezone.utc).isoformat(),
              "modifie_par": user.get("email") or user.get("id")}
    await db.configurateur_couts.replace_one({"id": IDENTIFIANT}, dict(config), upsert=True)
    return _vue(config)


@router.post("/reinitialiser")
async def reinitialiser(user: dict = Depends(require_admin_portail)):
    """Revient au chiffrage de départ (les lignes et la marge saisies sont remplacées)."""
    config = configuration_par_defaut()
    await db.configurateur_couts.replace_one({"id": IDENTIFIANT}, dict(config), upsert=True)
    return _vue(config)


@router.get("/page")
async def page(version: str = "interne", user: dict = Depends(require_lecture)):
    """Page HTML à imprimer : jamais gardée en cache, type non deviné, isolée (bac à sable) ; « allow-modals » permet le bouton Imprimer."""
    if version not in ("interne", "client", "total"):
        raise HTTPException(status_code=422, detail="Version attendue : interne, client ou total")
    # Le DG n'imprime que la version client : la version interne porte le prix de revient et la marge
    if version == "interne" and niveau_acces(user) != "complet":
        raise HTTPException(status_code=403, detail="Version interne réservée à l'administrateur du portail")
    # Lot 126 : la page du DG ne porte que le prix total de chaque ligne (pas de coût unitaire)
    rendu = version if niveau_acces(user) == "complet" else "total"
    return Response(content=page_html(await lire(), rendu), media_type="text/html; charset=utf-8", headers={
        "Content-Disposition": f'inline; filename="albarka-configurateur-couts-{version}.html"',
        "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
        "Content-Security-Policy": "sandbox allow-scripts allow-modals; default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'",
    })

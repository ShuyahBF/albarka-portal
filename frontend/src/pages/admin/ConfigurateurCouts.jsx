/*
  Lot 124 — « Configurateur de coûts » des missions de suivi sur le terrain (lot 125 : super admin = accès complet ; DG = consultation du prix total de chaque ligne
  (lot 126), sans prix de revient, ni marge, ni coût unitaire, que le serveur ne lui envoie pas ; personne d'autre).
  Rubriques d'une ligne : catégorie, intitulé, quantité, prix de revient, coût.  Coût = Prix de revient × (1 + marge / 100).
  Deux tableaux (investissement initial, coûts récurrents par mois) et le coût global ; tout se recalcule à l'écran dès
  qu'on change la marge ou une ligne, puis « Enregistrer » garde le chiffrage. Impression : page HTML du serveur
  (version interne avec prix de revient et marge, ou version client sans eux).
  API : /admin/configurateur-couts (backend/albarka_configurateur.py). Calculs : lib/configurateurCouts.js.
*/
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Calculator, Pencil, Percent, Plus, Printer, RotateCcw, Save, Trash2, Hash, Tag, FileText, Coins, CalendarClock, Users, Building2, Files, Tags, Check, X, Copy, BarChart3, Download, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiClient, extractError } from "@/lib/api";
import ConfigurateurGraphiques from "./ConfigurateurGraphiques";
import { BASES, PERIODICITES, facteur, calculer, categories, cout, fr, nombre } from "@/lib/configurateurCouts";

const LIGNE_VIDE = { categorie: "", intitule: "", quantite: "1", prix_revient: "", periodicite: "unique", base: "fixe" };
const champ = "w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600";

/** Un champ de la fenêtre : libellé AU-DESSUS, pictogramme dans le champ, astérisque si obligatoire, aide dessous (règle 16). */
function Champ({ libelle, icone: Icone, obligatoire, aide, children }) {
  return (
    <label className="block">
      <span className="text-xs font-semibold text-slate-700">{libelle}{obligatoire && <span className="text-red-600"> *</span>}</span>
      <span className="relative mt-1 block">
        <Icone className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-emerald-700" aria-hidden="true" />
        {children}
      </span>
      {aide && <span className="mt-1 block text-xs text-muted-foreground">{aide}</span>}
    </label>
  );
}

// Lot 127 — deux entrées : le menu du portail ouvre la CONSULTATION (même vue pour le DG et le super admin) ;
// Paramètres → « Configurateur de coûts » ouvre la saisie (`parametrage`), réservée au super admin.
export default function ConfigurateurCouts({ parametrage = false }) {
  const [config, setConfig] = useState(null);          // chiffrage en cours de saisie
  const [modifie, setModifie] = useState(false);       // « Modifié, non enregistré » (règle 15)
  const [erreur, setErreur] = useState("");
  const [occupe, setOccupe] = useState(false);
  const [saisie, setSaisie] = useState(null);          // ligne ouverte dans la fenêtre (création ou modification)
  const [acces, setAcces] = useState("complet");       // lot 125 : « complet » (super admin) ou « consultation » (DG)
  const [calculServeur, setCalculServeur] = useState(null);   // montants déjà calculés par le serveur (consultation)

  // Lot 129 — trois scénarios en onglets, chacun avec son chiffrage et ses coûts
  const [scenario, setScenario] = useState(1);         // onglet ouvert (1 à 3)
  const [onglets, setOnglets] = useState([]);          // [{ numero, nom }] donnés par le serveur
  // Lot 133 — 4e onglet « Graphiques » ; `apercus` = coûts affichés de chaque scénario ouvert, pour que le graphe suive
  // tout de suite un réglage pas encore enregistré ; `charge` = scénario auquel appartient le chiffrage affiché
  const [graphiques, setGraphiques] = useState(false);
  const [apercus, setApercus] = useState({});
  const charge = useRef(0);

  // Lecture du chiffrage enregistré du scénario ouvert (le serveur crée les chiffrages de départ à la première ouverture)
  useEffect(() => {
    apiClient.get("/admin/configurateur-couts", { params: parametrage ? { scenario } : { vue: "consultation", scenario } }).then(({ data }) => { charge.current = scenario; setAcces(data.acces || "complet"); setCalculServeur(data.calcul); setConfig(data.configuration); setOnglets(data.scenarios || []); setCats(data.categories || []); setModifie(false); depart.current = { mois: data.configuration.mois, agents: data.configuration.agents, clients: data.configuration.clients, pieces: data.configuration.pieces }; }).catch((e) => setErreur(extractError(e, "Accès refusé")));
  }, [parametrage, scenario]);

  // Changer d'onglet : en saisie, on prévient si des changements ne sont pas enregistrés (ils seraient perdus)
  const ouvrirScenario = (numero) => {
    if (numero === scenario) { setGraphiques(false); return; }
    if (modifie && !window.confirm("Des changements ne sont pas enregistrés. Changer de scénario sans les enregistrer ?")) return;
    setGraphiques(false);
    setScenario(numero);
  };

  // Tout est recalculé à l'écran à chaque changement (marge, mois, lignes)
  // En consultation (DG), la page n'a pas le prix de revient : elle affiche les montants calculés par le serveur
  const complet = acces === "complet";
  const calcul = useMemo(() => (complet ? calculer(config) : calculServeur), [config, complet, calculServeur]);

  // Lot 131 — CATÉGORIES gérées par le super admin (liste commune aux 3 scénarios) : créer, renommer, supprimer.
  const [cats, setCats] = useState([]);                // [{ nom, lignes }] : lignes = nombre de lignes enregistrées qui la portent
  const [gestionCats, setGestionCats] = useState(false);   // fenêtre « Catégories » ouverte
  const [nouvelleCat, setNouvelleCat] = useState("");
  const [renommage, setRenommage] = useState(null);    // { ancien, nom } : catégorie en cours de renommage
  // Liste proposée dans la fenêtre d'une ligne : catégories gérées + celles des lignes pas encore enregistrées
  const suggestions = useMemo(() => [...new Set([...cats.map((c) => c.nom), ...categories(config?.lignes)])]
    .sort((a, b) => a.localeCompare(b, "fr", { sensitivity: "base" })), [cats, config]);
  const actionCategorie = async (appel, enCours, fait) => {
    setOccupe(true);
    const attente = toast.loading(enCours);
    try { const { data } = await appel(); setCats(data.categories || []); toast.success(fait, { id: attente }); return true; }
    catch (e) { toast.error(extractError(e, "Opération impossible"), { id: attente }); return false; }
    finally { setOccupe(false); }
  };
  const creerCategorie = async () => {
    const nom = nouvelleCat.trim();
    if (!nom) { toast.error("Saisissez le nom de la catégorie"); return; }
    if (await actionCategorie(() => apiClient.post("/admin/configurateur-couts/categories", { nom }), "Ajout de la catégorie en cours…", "Catégorie ajoutée")) setNouvelleCat("");
  };
  const renommerCategorie = async () => {
    const { ancien } = renommage; const nom = renommage.nom.trim();
    if (!nom) { toast.error("Saisissez le nouveau nom"); return; }
    if (nom === ancien) { setRenommage(null); return; }
    if (await actionCategorie(() => apiClient.put("/admin/configurateur-couts/categories", { ancien, nom }), "Renommage de la catégorie en cours…", "Catégorie renommée dans les 3 scénarios")) {
      // Les lignes affichées suivent aussi (le serveur a déjà renommé celles des 3 scénarios enregistrés)
      setConfig((c) => ({ ...c, lignes: c.lignes.map((l) => (String(l.categorie).trim().toLowerCase() === ancien.trim().toLowerCase() ? { ...l, categorie: nom } : l)) }));
      setRenommage(null);
    }
  };
  const supprimerCategorie = async (c) => {
    if (!window.confirm(`Supprimer la catégorie « ${c.nom} » ?`)) return;
    await actionCategorie(() => apiClient.delete("/admin/configurateur-couts/categories", { params: { nom: c.nom } }), "Suppression de la catégorie en cours…", "Catégorie supprimée");
  };

  const changer = (cle, valeur) => { setConfig((c) => ({ ...c, [cle]: valeur })); setModifie(true); };

  // Lot 128 — CONSULTATION (DG, ou super admin depuis le portail) : durée, agents et pièces se règlent pour voir l'impact
  // sur les coûts. C'est une simulation : le serveur recalcule (il est seul à connaître les prix), rien n'est enregistré.
  // Lot 129 : chaque scénario garde ses valeurs essayées tant que la page reste ouverte (lot 130 : puis « Enregistrer »).
  const [essais, setEssais] = useState({});            // { numéro de scénario: valeurs essayées } ; absent = valeurs enregistrées
  const essai = essais[scenario] || null;
  const setEssai = (valeur) => setEssais((tous) => ({ ...tous, [scenario]: typeof valeur === "function" ? valeur(tous[scenario] || null) : valeur }));
  const depart = useRef(null);                         // valeurs enregistrées, pour « Valeurs de départ »
  const parametresEssai = (v) => ({ vue: "consultation", scenario, agents: Math.round(nombre(v.agents)), clients: Math.round(nombre(v.clients)), pieces: Math.round(nombre(v.pieces)), mois: Math.round(nombre(v.mois)) });
  const essaiValide = (v) => nombre(v.agents) >= 1 && nombre(v.agents) <= 1000 && nombre(v.clients) >= 0 && nombre(v.clients) <= 1000000 && nombre(v.pieces) >= 0 && nombre(v.pieces) <= 10000000 && nombre(v.mois) >= 1 && nombre(v.mois) <= 120;
  useEffect(() => {
    if (!essai || !essaiValide(essai)) return undefined;
    // Attente courte : un seul appel quand la saisie s'arrête, pas un par touche
    const minuteur = setTimeout(() => {
      apiClient.get("/admin/configurateur-couts", { params: parametresEssai(essai) })
        .then(({ data }) => setCalculServeur(data.calcul)).catch((e) => toast.error(extractError(e, "Calcul impossible")));
    }, 350);
    return () => clearTimeout(minuteur);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [essai, scenario]);
  // Lot 130 — le DG (ou le super admin depuis le portail) ENREGISTRE ses réglages pour ce scénario : durée, agents,
  // clients, pièces. Jamais « en silence » : bouton « Enregistrer » et mention « Modifié, non enregistré » (règle 15).
  const enregistrerEssai = async () => {
    if (!essai || !essaiValide(essai)) return;
    setOccupe(true);
    const attente = toast.loading("Enregistrement des réglages en cours…");
    try {
      const v = parametresEssai(essai);
      const { data } = await apiClient.put("/admin/configurateur-couts/hypotheses", { mois: v.mois, agents: v.agents, clients: v.clients, pieces: v.pieces }, { params: { scenario } });
      setCalculServeur(data.calcul); setConfig(data.configuration);
      depart.current = { mois: data.configuration.mois, agents: data.configuration.agents, clients: data.configuration.clients, pieces: data.configuration.pieces };
      setEssai(null);
      toast.success("Réglages enregistrés pour ce scénario", { id: attente });
    } catch (e) { toast.error(extractError(e, "Enregistrement impossible"), { id: attente }); } finally { setOccupe(false); }
  };
  const essayer = (cle, valeur) => setEssai((v) => ({ ...(v || depart.current), [cle]: valeur }));

  // Lot 133 — à chaque recalcul, l'aperçu du scénario OUVERT est noté ; le graphe ne s'en sert que pour un scénario
  // modifié et pas encore enregistré (sinon il prend les coûts enregistrés, relevés sur le serveur)
  useEffect(() => {
    if (!calcul || !config || charge.current !== scenario) return;
    setApercus((tous) => ({ ...tous, [scenario]: { nom: config.nom, mois: calcul.mois, initial: calcul.global.initial, mensuel: calcul.global.mensuel } }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calcul, scenario]);
  const apercusEnCours = useMemo(() => Object.fromEntries(Object.entries(apercus).filter(([n]) => (parametrage ? modifie && Number(n) === scenario : !!essais[n]))),
    [apercus, parametrage, modifie, scenario, essais]);

  // Enregistrement : les nombres saisis en texte sont convertis, puis le serveur renvoie le chiffrage tel qu'il l'a gardé
  const enregistrer = async () => {
    setOccupe(true);
    const attente = toast.loading("Enregistrement du chiffrage en cours…");
    try {
      const { data } = await apiClient.put("/admin/configurateur-couts", {
        titre: config.titre, nom: (config.nom || "").trim(), agents: Math.max(1, Math.round(nombre(config.agents))), clients: Math.max(0, Math.round(nombre(config.clients))), pieces: Math.max(0, Math.round(nombre(config.pieces))), marge: nombre(config.marge), mois: Math.max(1, Math.round(nombre(config.mois))),
        lignes: config.lignes.map((l) => ({ ...l, quantite: nombre(l.quantite), prix_revient: nombre(l.prix_revient) })),
      }, { params: { scenario } });
      setConfig(data.configuration); setOnglets(data.scenarios || []); setCats(data.categories || []); setModifie(false);
      toast.success("Chiffrage enregistré", { id: attente });
    } catch (e) { toast.error(extractError(e, "Enregistrement impossible"), { id: attente }); } finally { setOccupe(false); }
  };

  const reinitialiser = async () => {
    if (!window.confirm("Remettre ce scénario au chiffrage de départ ? Ses lignes et sa marge seront remplacées ; les autres scénarios ne changent pas.")) return;
    setOccupe(true);
    const attente = toast.loading("Retour au chiffrage de départ en cours…");
    try {
      const { data } = await apiClient.post("/admin/configurateur-couts/reinitialiser", null, { params: { scenario } });
      setConfig(data.configuration); setOnglets(data.scenarios || []); setCats(data.categories || []); setModifie(false);
      toast.success("Chiffrage de départ rétabli", { id: attente });
    } catch (e) { toast.error(extractError(e, "Opération impossible"), { id: attente }); } finally { setOccupe(false); }
  };

  // Lot 132 — copie du scénario OUVERT (tel qu'enregistré) vers un autre : la destination est remplacée mais garde son nom
  const copierVers = async (cible) => {
    const nomDe = (n) => (onglets.find((o) => o.numero === n) || {}).nom || `Scénario ${n}`;
    if (!window.confirm(`Copier « ${nomDe(scenario)} » vers « ${nomDe(cible)} » ? La marge, les hypothèses et les lignes de « ${nomDe(cible)} » seront remplacées ; son nom est conservé.`)) return;
    setOccupe(true);
    const attente = toast.loading("Copie du scénario en cours…");
    try {
      const { data } = await apiClient.post("/admin/configurateur-couts/copier", null, { params: { source: scenario, cible } });
      setOnglets(data.scenarios || []); setCats(data.categories || []);
      toast.success(`« ${nomDe(scenario)} » copié vers « ${nomDe(cible)} »`, { id: attente });
    } catch (e) { toast.error(extractError(e, "Copie impossible"), { id: attente }); } finally { setOccupe(false); }
  };

  // Lot 136 — Export : le serveur fournit le fichier (catégories, éléments et coûts des 3 scénarios), le navigateur le télécharge.
  // Le même fichier se réimporte ici ou sur SAWALI.
  const exporter = async () => {
    const attente = toast.loading("Export en cours…");
    try {
      const { data } = await apiClient.get("/admin/configurateur-couts/export", { responseType: "blob" });
      const lien = document.createElement("a");
      lien.href = URL.createObjectURL(new Blob([data], { type: "application/json" }));
      lien.download = `configurateur-couts-albarka-${new Date().toISOString().slice(0, 10)}.json`;
      lien.click();
      URL.revokeObjectURL(lien.href);
      toast.success("Fichier exporté : catégories, éléments et coûts des 3 scénarios", { id: attente });
    } catch (e) { toast.error(extractError(e, "Export impossible"), { id: attente }); }
  };

  // Lot 136 — Import : le fichier choisi est lu puis envoyé au serveur, qui AJOUTE les éléments nouveaux.
  // Un élément dont l'intitulé existe déjà dans le scénario est MIS À JOUR : intitulé gardé, autres champs repris du fichier.
  const importer = async (fichier) => {
    if (!fichier) return;
    let contenu;
    try { contenu = JSON.parse(await fichier.text()); } catch { toast.error("Ce fichier n'est pas un export du configurateur"); return; }
    const nb = (contenu.scenarios || []).reduce((n, x) => n + (x.lignes || []).length, 0);
    if (!window.confirm(`Importer « ${fichier.name} » (origine : ${contenu.origine || "inconnue"}, ${nb} ligne(s)) ? Les lignes dont l'intitulé existe déjà sont MISES À JOUR (catégorie, quantité, prix de revient… repris du fichier) ; les lignes nouvelles sont ajoutées.`)) return;
    setOccupe(true);
    const attente = toast.loading("Import en cours…");
    try {
      const { data } = await apiClient.post("/admin/configurateur-couts/import", contenu, { params: { scenario } });
      setCalculServeur(data.calcul); setConfig(data.configuration); setOnglets(data.scenarios || []); setCats(data.categories || []); setModifie(false);
      const r = data.import || {};
      toast.success(`Import terminé : ${r.ajoutees || 0} ligne(s) ajoutée(s), ${r.mises_a_jour || 0} mise(s) à jour, ${r.inchangees || 0} inchangée(s), ${r.categories || 0} catégorie(s) nouvelle(s)`, { id: attente });
    } catch (e) { toast.error(extractError(e, "Import impossible"), { id: attente }); } finally { setOccupe(false); }
  };

  // Impression : la page HTML vient du serveur (donc du chiffrage ENREGISTRÉ) et s'ouvre dans un nouvel onglet
  const imprimer = async (version) => {
    const attente = toast.loading("Préparation de la page à imprimer en cours…");
    try {
      const { data } = await apiClient.get("/admin/configurateur-couts/page", { params: version === "total" && essai && essaiValide(essai) ? { ...parametresEssai(essai), version, vue: undefined } : { version, scenario }, responseType: "blob" });
      window.open(URL.createObjectURL(new Blob([data], { type: "text/html" })), "_blank");
      toast.success("Page ouverte : bouton « Imprimer » en haut de la page", { id: attente });
    } catch (e) { toast.error(extractError(e, "Page indisponible"), { id: attente }); }
  };

  // Fenêtre unique pour créer ET modifier une ligne
  const validerLigne = () => {
    const l = { ...saisie, categorie: saisie.categorie.trim(), intitule: saisie.intitule.trim() };
    if (!l.categorie || !l.intitule) { toast.error("La catégorie et l'intitulé sont obligatoires"); return; }
    if (nombre(l.quantite) < 0 || nombre(l.prix_revient) < 0) { toast.error("La quantité et le prix de revient ne peuvent pas être négatifs"); return; }
    setConfig((c) => ({ ...c, lignes: l.id ? c.lignes.map((x) => (x.id === l.id ? l : x)) : [...c.lignes, { ...l, id: `n${Date.now()}` }] }));
    setModifie(true); setSaisie(null);
  };
  const supprimer = (l) => {
    if (!window.confirm(`Supprimer la ligne « ${l.intitule} » ?`)) return;
    setConfig((c) => ({ ...c, lignes: c.lignes.filter((x) => x.id !== l.id) })); setModifie(true);
  };

  if (erreur) return <div className="p-6 text-sm text-red-700">{erreur}</div>;
  if (!config) return <div className="p-6 text-sm text-muted-foreground">Chargement…</div>;

  return (
    <div className="space-y-5" data-testid="configurateur-couts">
      {/* En-tête : titre et actions */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2"><Calculator className="w-6 h-6 text-[#0F6B4A]" /> Configurateur de coûts</h1>
          {/* Lot 128 : cette mention (titre du chiffrage, formule) n'est affichée qu'au super admin, dans Paramètres */}
          {complet && <p className="text-sm text-muted-foreground mt-1 max-w-3xl">{config.titre}. Coût = Prix de revient × (1 + marge / 100) ; total d'une ligne = quantité × coût. Montants en FCFA.</p>}
        </div>
        <div className={graphiques ? "hidden" : "flex flex-wrap items-center gap-2"}>
          {modifie && <span className="text-xs font-semibold text-orange-700" data-testid="configurateur-modifie">Modifié, non enregistré</span>}
          {/* Saisie et version interne : super admin seulement (lot 125) */}
          {complet && (<>
          <Button size="sm" className="bg-[#0F6B4A] hover:bg-[#0A4E36] text-white" onClick={() => setSaisie({ ...LIGNE_VIDE })}><Plus className="w-4 h-4 mr-1" /> Nouvelle ligne</Button>
          <Button size="sm" variant="outline" onClick={() => setGestionCats(true)} title="Créer, renommer ou supprimer les catégories" data-testid="configurateur-categories-bouton"><Tags className="w-4 h-4 mr-1" /> Catégories</Button>
          <Button size="sm" variant="outline" disabled={!modifie || occupe} onClick={enregistrer} data-testid="configurateur-enregistrer"><Save className="w-4 h-4 mr-1" /> Enregistrer</Button>
          <Button size="sm" variant="outline" disabled={modifie} title={modifie ? "Enregistrez d'abord : la page imprime le chiffrage enregistré" : "Avec le prix de revient et la marge"} onClick={() => imprimer("interne")}><Printer className="w-4 h-4 mr-1" /> Imprimer</Button>
          </>)}
          <Button size="sm" variant="outline" disabled={modifie} title={modifie ? "Enregistrez d'abord : la page imprime le chiffrage enregistré" : (complet ? "Sans le prix de revient ni la marge" : "Ouvrir la page à imprimer")} onClick={() => imprimer(complet ? "client" : "total")}><Printer className="w-4 h-4 mr-1" /> {complet ? "Imprimer la version client" : "Imprimer"}</Button>
          {/* Lot 132 — liste « Copier vers… » : les autres scénarios (1 vers 2, 1 vers 3, 2 vers 1…) */}
          {complet && onglets.length > 1 && (
          <label className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 h-9 text-sm" title={modifie ? "Enregistrez d'abord : la copie reprend le scénario enregistré" : "Copier ce scénario vers un autre"}>
            <Copy className="w-4 h-4 text-slate-600" />
            <select className="bg-transparent text-sm focus:outline-none disabled:opacity-50" value="" disabled={modifie || occupe} onChange={(e) => { if (e.target.value) copierVers(Number(e.target.value)); }} aria-label="Copier ce scénario vers" data-testid="configurateur-copier">
              <option value="">Copier vers…</option>
              {onglets.filter((o) => o.numero !== scenario).map((o) => <option key={o.numero} value={o.numero}>{o.nom}</option>)}
            </select>
          </label>
          )}
          {/* Pictogrammes : exporter = flèche qui sort (vers le haut), importer = flèche qui entre (vers le bas) */}
          {/* Lot 136 — export et import du chiffrage (fichier commun avec SAWALI) : compte qui a la saisie seulement */}
          {complet && (<>
          <Button size="sm" variant="outline" disabled={modifie || occupe} title={modifie ? "Enregistrez d'abord : l'export reprend le chiffrage enregistré" : "Télécharger les catégories, éléments et coûts des 3 scénarios"} onClick={exporter} data-testid="configurateur-exporter"><Upload className="w-4 h-4 mr-1" /> Exporter</Button>
          <label className={`inline-flex items-center rounded-md border border-slate-300 bg-white px-3 h-9 text-sm font-medium ${modifie || occupe ? "opacity-50 pointer-events-none" : "cursor-pointer hover:bg-slate-50"}`} title={modifie ? "Enregistrez d'abord vos changements" : "Importer un fichier exporté d'ALBARKA ou de SAWALI : les lignes dont l'intitulé existe déjà sont mises à jour"}>
            <Download className="w-4 h-4 mr-1" /> Importer
            <input type="file" accept="application/json,.json" className="hidden" disabled={modifie || occupe} onChange={(e) => { const f = e.target.files[0]; e.target.value = ""; importer(f); }} data-testid="configurateur-importer" />
          </label>
          </>)}
          {complet && (
          <Button size="sm" variant="ghost" disabled={occupe} onClick={reinitialiser}><RotateCcw className="w-4 h-4 mr-1" /> Chiffrage de départ</Button>
          )}
        </div>
      </div>

      {/* Lot 129 — onglets des scénarios (3 au plus) : chacun a sa configuration et ses coûts */}
      {onglets.length > 0 && (
        <div className="flex flex-wrap gap-1 border-b border-slate-200" role="tablist" aria-label="Scénarios" data-testid="configurateur-scenarios">
          {onglets.map((o) => (
            <button key={o.numero} type="button" role="tab" aria-selected={!graphiques && o.numero === scenario} onClick={() => ouvrirScenario(o.numero)} data-testid={`scenario-${o.numero}`}
              className={`-mb-px rounded-t-md border px-4 py-2 text-sm font-semibold ${!graphiques && o.numero === scenario ? "border-slate-200 border-b-white bg-white text-[#0F6B4A]" : "border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900"}`}>
              {o.nom}{o.numero !== scenario && essais[o.numero] ? " •" : ""}
            </button>
          ))}
          {/* Lot 133 — 4e onglet : graphiques des coûts des scénarios (super admin et DG) */}
          <button type="button" role="tab" aria-selected={graphiques} onClick={() => setGraphiques(true)} data-testid="onglet-graphiques"
            className={`-mb-px inline-flex items-center gap-1.5 rounded-t-md border px-4 py-2 text-sm font-semibold ${graphiques ? "border-slate-200 border-b-white bg-white text-[#0F6B4A]" : "border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900"}`}>
            <BarChart3 className="h-4 w-4" /> Graphiques
          </button>
        </div>
      )}

      {graphiques && <ConfigurateurGraphiques apercus={apercusEnCours} />}
      <div className={graphiques ? "hidden" : "space-y-5"}>
      {/* Paramètres du chiffrage (lot 128) — super admin dans Paramètres : tout le bloc, enregistré.
          Consultation (DG, ou super admin depuis le portail) : durée, agents et pièces seulement, en simulation. */}
      {complet ? (
      <div className="albarka-card p-4 grid gap-4 md:grid-cols-3 lg:grid-cols-6 border-l-4 border-l-emerald-600">
        <Champ libelle="Nom du scénario" icone={Tag} aide="Affiché sur l'onglet">
          <input className={champ} value={config.nom ?? ""} maxLength={40} placeholder={`Scénario ${scenario}`} onChange={(e) => changer("nom", e.target.value)} data-testid="configurateur-nom" />
        </Champ>
        <Champ libelle="Marge (%)" icone={Percent} obligatoire aide="Appliquée à toutes les lignes">
          <input className={`${champ} text-right tabular-nums`} inputMode="decimal" value={config.marge} onChange={(e) => changer("marge", e.target.value)} data-testid="configurateur-marge" />
        </Champ>
        <Champ libelle="Durée (mois)" icone={CalendarClock} obligatoire aide="Pour le coût global">
          <input className={`${champ} text-right tabular-nums`} inputMode="numeric" value={config.mois} onChange={(e) => changer("mois", e.target.value)} />
        </Champ>
        <Champ libelle="Agents" icone={Users} obligatoire aide="Hypothèse : lignes « par agent »">
          <input className={`${champ} text-right tabular-nums`} inputMode="numeric" value={config.agents ?? ""} onChange={(e) => changer("agents", e.target.value)} data-testid="configurateur-agents" />
        </Champ>
        <Champ libelle="Clients" icone={Building2} aide="Hypothèse : lignes « par client »">
          <input className={`${champ} text-right tabular-nums`} inputMode="numeric" value={config.clients ?? ""} onChange={(e) => changer("clients", e.target.value)} />
        </Champ>
        <Champ libelle="Pièces par mois" icone={Files} obligatoire aide="Hypothèse : lignes « pour 1 000 pièces »">
          <input className={`${champ} text-right tabular-nums`} inputMode="numeric" value={config.pieces ?? ""} onChange={(e) => changer("pieces", e.target.value)} data-testid="configurateur-pieces" />
        </Champ>
      </div>
      ) : (
      <div className="albarka-card p-4 border-l-4 border-l-emerald-600" data-testid="configurateur-hypotheses">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <Champ libelle="Durée (mois)" icone={CalendarClock} obligatoire aide="Pour le coût global">
            <input className={`${champ} text-right tabular-nums`} inputMode="numeric" value={(essai || config).mois ?? ""} onChange={(e) => essayer("mois", e.target.value)} data-testid="essai-mois" />
          </Champ>
          <Champ libelle="Agents de terrain" icone={Users} obligatoire aide="Nombre d'agents en mission">
            <input className={`${champ} text-right tabular-nums`} inputMode="numeric" value={(essai || config).agents ?? ""} onChange={(e) => essayer("agents", e.target.value)} data-testid="essai-agents" />
          </Champ>
          <Champ libelle="Clients" icone={Building2} obligatoire aide="Nombre de clients suivis">
            <input className={`${champ} text-right tabular-nums`} inputMode="numeric" value={(essai || config).clients ?? ""} onChange={(e) => essayer("clients", e.target.value)} data-testid="essai-clients" />
          </Champ>
          <Champ libelle="Pièces par mois" icone={Files} obligatoire aide="Pièces comptables scannées chaque mois">
            <input className={`${champ} text-right tabular-nums`} inputMode="numeric" value={(essai || config).pieces ?? ""} onChange={(e) => essayer("pieces", e.target.value)} data-testid="essai-pieces" />
          </Champ>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>{essai && !essaiValide(essai)
            ? <span className="font-semibold text-red-700">Valeurs attendues : 1 à 1 000 agents, 0 à 1 000 000 clients, 0 à 10 000 000 pièces, 1 à 120 mois.</span>
            : (essai ? <span className="font-semibold text-orange-700" data-testid="essai-modifie">Modifié, non enregistré</span>
              : "Changez une valeur pour voir l'impact sur les coûts de ce scénario, puis enregistrez vos réglages.")}</span>
          {essai && (
            <span className="flex flex-wrap items-center gap-3">
              <button type="button" className="inline-flex items-center gap-1 font-semibold text-slate-600 hover:underline" onClick={() => { setEssai(null); apiClient.get("/admin/configurateur-couts", { params: { vue: "consultation", scenario } }).then(({ data }) => setCalculServeur(data.calcul)).catch(() => {}); }} data-testid="essai-depart">
                <RotateCcw className="h-3.5 w-3.5" /> Annuler
              </button>
              <Button size="sm" className="bg-[#0F6B4A] hover:bg-[#0A4E36] text-white" disabled={occupe || !essaiValide(essai)} onClick={enregistrerEssai} data-testid="essai-enregistrer"><Save className="w-4 h-4 mr-1" /> Enregistrer</Button>
            </span>
          )}
        </div>
      </div>
      )}

      {/* Un tableau par section : investissement initial, puis coûts récurrents par mois */}
      {calcul.sections.map((s) => (
        <div key={s.periodicite} className="space-y-2">
          <h2 className="text-lg font-semibold text-emerald-900">{s.titre}</h2>
          <div className="albarka-card overflow-x-auto">
            <table className="w-full text-sm tableau" data-testid={`configurateur-tableau-${s.periodicite}`}>
              <thead>
                <tr className="text-left border-b bg-emerald-50 text-emerald-900">
                  <th className="p-3">Catégorie</th>
                  <th className="p-3">Intitulé</th>
                  <th className="p-3 text-right">Quantité</th>
                  {complet && <th className="p-3 text-right text-sky-800">Prix de revient</th>}
                  {complet && <th className="p-3 text-right text-emerald-800">Coût</th>}
                  <th className="p-3 text-right">{complet ? "Total" : "Prix total"}</th>
                  {complet && <th className="p-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {s.lignes.map((l) => (
                  <tr key={l.id} className="border-b last:border-0">
                    <td className="p-3 text-slate-700">{l.categorie}</td>
                    <td className="p-3 font-medium">{l.intitule}</td>
                    <td className="p-3 text-right tabular-nums">{fr(complet ? l.quantite_retenue : l.quantite)}{complet && l.base && l.base !== "fixe" && <span className="block text-[11px] text-muted-foreground">{fr(l.quantite)} {BASES.find((b) => b.code === l.base)?.court}</span>}</td>
                    {complet && <td className="p-3 text-right tabular-nums text-sky-800">{fr(l.prix_revient)}</td>}
                    {complet && <td className="p-3 text-right tabular-nums text-emerald-800">{fr(l.cout)}</td>}
                    <td className="p-3 text-right tabular-nums font-semibold">{fr(l.total)}</td>
                    {complet && (
                    <td className="p-3 text-right whitespace-nowrap">
                      <button type="button" className="p-1.5 rounded hover:bg-slate-100 text-sky-700" title="Modifier la ligne" aria-label={`Modifier ${l.intitule}`} onClick={() => setSaisie({ ...l, quantite: String(l.quantite), prix_revient: String(l.prix_revient) })}><Pencil className="w-4 h-4" /></button>
                      <button type="button" className="p-1.5 rounded hover:bg-red-50 text-red-700" title="Supprimer la ligne" aria-label={`Supprimer ${l.intitule}`} onClick={() => supprimer(l)}><Trash2 className="w-4 h-4" /></button>
                    </td>
                    )}
                  </tr>
                ))}
                {s.lignes.length === 0 && <tr><td colSpan={complet ? 7 : 4} className="p-4 text-center text-muted-foreground">Aucune ligne dans cette section.</td></tr>}
              </tbody>
              <tfoot>
                <tr className="bg-orange-50 font-semibold">
                  <td className="p-3" colSpan={complet ? 5 : 3}>Total — {s.titre.toLowerCase()}</td>
                  <td className="p-3 text-right tabular-nums" data-testid={`configurateur-total-${s.periodicite}`}>{fr(s.total)}</td>
                  {complet && <td className="p-3" />}
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      ))}

      {/* Coût global */}
      <div className="space-y-2">
        <h2 className="text-lg font-semibold text-emerald-900">Coût global</h2>
        <div className="albarka-card overflow-x-auto">
          <table className="w-full text-sm tableau" data-testid="configurateur-global">
            <tbody>
              <tr className="border-b"><td className="p-3">Investissement initial</td><td className="p-3 text-right tabular-nums">{fr(calcul.global.initial)}</td></tr>
              <tr className="border-b"><td className="p-3">Récurrent sur {calcul.mois} mois ({fr(calcul.global.mensuel)} par mois)</td><td className="p-3 text-right tabular-nums">{fr(calcul.global.recurrent)}</td></tr>
              {complet && <tr className="border-b text-sky-800"><td className="p-3">Total au prix de revient (interne)</td><td className="p-3 text-right tabular-nums">{fr(calcul.global.total_revient)}</td></tr>}
              {complet && <tr className="border-b text-sky-800"><td className="p-3">Marge dégagée (interne)</td><td className="p-3 text-right tabular-nums">{fr(calcul.global.total - calcul.global.total_revient)}</td></tr>}
            </tbody>
            <tfoot>
              <tr className="bg-orange-50 font-semibold"><td className="p-3">Coût global sur {calcul.mois} mois</td><td className="p-3 text-right tabular-nums" data-testid="configurateur-total-global">{fr(calcul.global.total)}</td></tr>
            </tfoot>
          </table>
        </div>
      </div>

      </div>

      {/* Fenêtre unique : créer ou modifier une ligne */}
      <Dialog open={!!saisie} onOpenChange={(ouvert) => !ouvert && setSaisie(null)}>
        <DialogContent className="max-w-xl p-0 overflow-hidden">
          {saisie && (
            <>
              <DialogHeader className="bg-emerald-50 px-5 py-4 border-b">
                <DialogTitle className="flex items-center gap-3 text-emerald-900">
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#0F6B4A] text-white"><Calculator className="h-5 w-5" /></span>
                  {saisie.id ? "Modifier la ligne" : "Nouvelle ligne"}
                </DialogTitle>
              </DialogHeader>
              <div className="px-5 py-4 space-y-4">
                <div className="grid gap-4 md:grid-cols-2 border-l-4 border-l-emerald-600 pl-3">
                  <Champ libelle="Catégorie" icone={Tag} obligatoire aide="Liste gérée par le bouton « Catégories »">
                    <select className={champ} value={saisie.categorie} onChange={(e) => setSaisie({ ...saisie, categorie: e.target.value })} data-testid="ligne-categorie">
                      <option value="">— Choisir une catégorie —</option>
                      {[...new Set([...suggestions, ...(saisie.categorie ? [saisie.categorie] : [])])].map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </Champ>
                  <Champ libelle="Périodicité" icone={CalendarClock} obligatoire>
                    <select className={champ} value={saisie.periodicite} onChange={(e) => setSaisie({ ...saisie, periodicite: e.target.value })}>
                      {PERIODICITES.map((p) => <option key={p.code} value={p.code}>{p.libelle}</option>)}
                    </select>
                  </Champ>
                  <div className="md:col-span-2">
                    <Champ libelle="Intitulé" icone={FileText} obligatoire>
                      <input className={champ} value={saisie.intitule} maxLength={160} placeholder="Render (serveur)" onChange={(e) => setSaisie({ ...saisie, intitule: e.target.value })} data-testid="ligne-intitule" />
                    </Champ>
                  </div>
                </div>
                <div className="grid gap-4 md:grid-cols-3 border-l-4 border-l-sky-600 pl-3">
                  <div className="md:col-span-3">
                    <Champ libelle="Quantité comptée" icone={Users} obligatoire aide="Par agent, par client ou pour 1 000 pièces : la ligne suit l'hypothèse correspondante">
                      <select className={champ} value={saisie.base || "fixe"} onChange={(e) => setSaisie({ ...saisie, base: e.target.value })} data-testid="ligne-base">
                        {BASES.map((b) => <option key={b.code} value={b.code}>{b.libelle}</option>)}
                      </select>
                    </Champ>
                  </div>
                  <Champ libelle="Quantité" icone={Hash} obligatoire>
                    <input className={`${champ} text-right tabular-nums`} inputMode="decimal" value={saisie.quantite} placeholder="1" onChange={(e) => setSaisie({ ...saisie, quantite: e.target.value })} />
                  </Champ>
                  <Champ libelle="Prix de revient" icone={Coins} obligatoire aide="Unitaire, en FCFA">
                    <input className={`${champ} text-right tabular-nums`} inputMode="decimal" value={saisie.prix_revient} placeholder="18000" onChange={(e) => setSaisie({ ...saisie, prix_revient: e.target.value })} data-testid="ligne-prix" />
                  </Champ>
                  <div>
                    <span className="text-xs font-semibold text-slate-700">Coût (marge {fr(config.marge)} %)</span>
                    <p className="mt-1 rounded-md bg-emerald-50 px-3 py-2 text-right text-sm font-semibold tabular-nums text-emerald-900" data-testid="ligne-cout">{fr(cout(saisie.prix_revient, config.marge))}</p>
                    <span className="mt-1 block text-xs text-muted-foreground">Total : {fr(Math.round(nombre(saisie.quantite) * facteur(saisie.base, config.agents, config.pieces, config.clients) * cout(saisie.prix_revient, config.marge)))}</span>
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 border-t bg-slate-50 px-5 py-3">
                <Button variant="outline" size="sm" onClick={() => setSaisie(null)}>Annuler</Button>
                <Button size="sm" className="bg-[#0F6B4A] hover:bg-[#0A4E36] text-white" onClick={validerLigne} data-testid="ligne-valider">Valider</Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Lot 131 — fenêtre « Catégories » (super admin) : une liste commune aux 3 scénarios */}
      <Dialog open={gestionCats} onOpenChange={(ouvert) => { if (!ouvert) { setGestionCats(false); setRenommage(null); } }}>
        <DialogContent className="max-w-lg p-0 overflow-hidden">
          <DialogHeader className="bg-emerald-50 px-5 py-4 border-b">
            <DialogTitle className="flex items-center gap-3 text-emerald-900">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#0F6B4A] text-white"><Tags className="h-5 w-5" /></span>
              Catégories du configurateur
            </DialogTitle>
          </DialogHeader>
          <div className="px-5 py-4 space-y-4">
            <div className="border-l-4 border-l-emerald-600 pl-3">
              <Champ libelle="Nouvelle catégorie" icone={Tag} aide="Commune aux 3 scénarios ; proposée dans la fenêtre d'une ligne">
                <input className={champ} value={nouvelleCat} maxLength={60} placeholder="Déplacements" onChange={(e) => setNouvelleCat(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") creerCategorie(); }} data-testid="categorie-nouvelle" />
              </Champ>
              <div className="mt-2 flex justify-end">
                <Button size="sm" className="bg-[#0F6B4A] hover:bg-[#0A4E36] text-white" disabled={occupe || !nouvelleCat.trim()} onClick={creerCategorie} data-testid="categorie-ajouter"><Plus className="w-4 h-4 mr-1" /> Ajouter</Button>
              </div>
            </div>
            <div className="max-h-80 overflow-y-auto rounded-md border">
              <table className="w-full text-sm tableau" data-testid="categories-tableau">
                <thead>
                  <tr className="text-left border-b bg-emerald-50 text-emerald-900"><th className="p-2.5">Catégorie</th><th className="p-2.5 text-right">Lignes</th><th className="p-2.5 text-right">Actions</th></tr>
                </thead>
                <tbody>
                  {cats.map((c) => (
                    <tr key={c.nom} className="border-b last:border-0">
                      <td className="p-2.5">
                        {renommage?.ancien === c.nom
                          ? <input autoFocus className="w-full rounded-md border border-slate-300 px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600" value={renommage.nom} maxLength={60} onChange={(e) => setRenommage({ ...renommage, nom: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") renommerCategorie(); if (e.key === "Escape") setRenommage(null); }} data-testid="categorie-renommage" />
                          : <span className="font-medium">{c.nom}</span>}
                      </td>
                      <td className="p-2.5 text-right tabular-nums text-slate-600">{fr(c.lignes)}</td>
                      <td className="p-2.5 text-right whitespace-nowrap">
                        {renommage?.ancien === c.nom ? (<>
                          <button type="button" className="p-1.5 rounded hover:bg-emerald-50 text-emerald-700" title="Valider le nouveau nom" aria-label="Valider le nouveau nom" disabled={occupe} onClick={renommerCategorie}><Check className="w-4 h-4" /></button>
                          <button type="button" className="p-1.5 rounded hover:bg-slate-100 text-slate-600" title="Annuler" aria-label="Annuler le renommage" onClick={() => setRenommage(null)}><X className="w-4 h-4" /></button>
                        </>) : (<>
                          <button type="button" className="p-1.5 rounded hover:bg-slate-100 text-sky-700" title="Renommer (les lignes des 3 scénarios suivent)" aria-label={`Renommer ${c.nom}`} onClick={() => setRenommage({ ancien: c.nom, nom: c.nom })}><Pencil className="w-4 h-4" /></button>
                          <button type="button" className="p-1.5 rounded hover:bg-red-50 text-red-700 disabled:opacity-30 disabled:hover:bg-transparent" disabled={occupe || c.lignes > 0} title={c.lignes > 0 ? "Utilisée par des lignes : changez d'abord leur catégorie" : "Supprimer la catégorie"} aria-label={`Supprimer ${c.nom}`} onClick={() => supprimerCategorie(c)}><Trash2 className="w-4 h-4" /></button>
                        </>)}
                      </td>
                    </tr>
                  ))}
                  {cats.length === 0 && <tr><td colSpan={3} className="p-4 text-center text-muted-foreground">Aucune catégorie.</td></tr>}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-muted-foreground">« Lignes » compte les lignes enregistrées des 3 scénarios. Une catégorie utilisée ne peut pas être supprimée.</p>
          </div>
          <div className="flex items-center justify-end gap-2 border-t bg-slate-50 px-5 py-3">
            <Button variant="outline" size="sm" onClick={() => { setGestionCats(false); setRenommage(null); }}>Fermer</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

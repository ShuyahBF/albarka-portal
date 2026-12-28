// Lot 139 — Visas : le DG voit les traitements de ses collaborateurs en attente et les vise ou les refuse.
// La même page en « mes = true » montre au collaborateur l'état de ses propres traitements.
import React, { useCallback, useEffect, useState } from "react";
import { Check, X, RefreshCw, ArrowUpDown, ArrowUp, ArrowDown } from "lucide-react";
import { toast } from "sonner";
import { apiClient, extractError } from "@/lib/api";

const ETATS = { en_attente: "En attente", vise: "Visé", refuse: "Refusé" };
const COULEURS = { en_attente: "bg-amber-100 text-amber-800", vise: "bg-emerald-100 text-emerald-800", refuse: "bg-red-100 text-red-700" };
const COLONNES = [["le", "Date"], ["agent_nom", "Collaborateur"], ["client_nom", "Client"], ["type", "Nature"], ["libelle", "Élément"], ["statut", "État"]];

export default function AdminVisas({ mes = false }) {
  const [items, setItems] = useState([]);
  const [resume, setResume] = useState([]);
  const [statut, setStatut] = useState("en_attente");
  const [tri, setTri] = useState({ col: null, sens: 1 });
  const [refus, setRefus] = useState(null);       // traitement en cours de refus
  const [motif, setMotif] = useState("");

  const charger = useCallback(async (annoncer) => {
    if (annoncer) toast.info("Actualisation en cours…");
    try {
      const { data } = await apiClient.get(mes ? "/visas/miens" : `/visas?statut=${statut}`);
      setItems(data.items); setResume(data.resume || []);
      if (annoncer) toast.success(`${data.items.length} traitement(s) relus`);
    } catch (err) {
      toast.error(extractError(err, "Lecture impossible"));
    }
  }, [mes, statut]);
  useEffect(() => { charger(false); }, [charger]);

  const decider = async (visa, decision, commentaire = "") => {
    toast.info("Enregistrement en cours…");
    try {
      await apiClient.post(`/visas/${visa.id}`, { decision, commentaire });
      toast.success(decision === "vise" ? "Visa apposé" : "Traitement refusé");
      setRefus(null); setMotif("");
      charger(false);
    } catch (err) {
      toast.error(extractError(err, "Décision impossible"));
    }
  };

  const trier = (col) => setTri((t) => (t.col !== col ? { col, sens: 1 } : t.sens === 1 ? { col, sens: -1 } : { col: null, sens: 1 }));
  const lignes = tri.col
    ? [...items].sort((a, b) => tri.sens * String(a[tri.col] || "").localeCompare(String(b[tri.col] || ""), "fr", { sensitivity: "base" }))
    : items;

  return (
    <div className="space-y-4" data-testid="page-visas">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-3xl">{mes ? "Mes Visas" : "Visas"}</h1>
        {!mes && (
          <select value={statut} onChange={(e) => setStatut(e.target.value)} className="border rounded-md px-2 py-2 text-sm">
            {Object.entries(ETATS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        )}
        <button type="button" onClick={() => charger(true)} className="ml-auto inline-flex items-center gap-1 border rounded-md px-3 py-2 text-sm">
          <RefreshCw className="w-4 h-4" />Actualiser
        </button>
      </div>
      {!mes && resume.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {resume.map((r) => (
            <span key={r.agent_id} className="albarka-card px-3 py-2 text-sm">{r.agent_nom} : <b className="text-amber-700">{r.en_attente}</b> en attente</span>
          ))}
        </div>
      )}
      <div className="albarka-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left">
              {COLONNES.map(([col, titre]) => (
                <th key={col} className="p-2">
                  <button type="button" onClick={() => trier(col)} className={`inline-flex items-center gap-1 font-semibold ${tri.col === col ? "text-orange-600" : ""}`}>
                    {titre}{tri.col !== col ? <ArrowUpDown className="w-3 h-3 opacity-40" /> : tri.sens === 1 ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />}
                  </button>
                </th>
              ))}
              <th className="p-2">{mes ? "Motif" : "Décision"}</th>
            </tr>
          </thead>
          <tbody>
            {lignes.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-muted-foreground">Aucun traitement.</td></tr>}
            {lignes.map((v) => (
              <tr key={v.id} className="border-b align-top">
                <td className="p-2 whitespace-nowrap">{new Date(v.le).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</td>
                <td className="p-2">{v.agent_nom}</td>
                <td className="p-2 text-blue-800">{v.client_nom || "—"}</td>
                <td className="p-2">{v.type} · {v.action === "creation" ? "créé" : "modifié"}</td>
                <td className="p-2">{v.libelle}</td>
                <td className="p-2"><span className={`albarka-chip ${COULEURS[v.statut]}`}>{ETATS[v.statut]}</span></td>
                <td className="p-2 whitespace-nowrap">
                  {mes && (v.commentaire || "—")}
                  {!mes && v.statut === "en_attente" && refus !== v.id && (
                    <>
                      <button type="button" onClick={() => decider(v, "vise")} className="inline-flex items-center gap-1 mr-1 px-2 py-1 rounded-md bg-emerald-700 text-white"><Check className="w-4 h-4" />Viser</button>
                      <button type="button" onClick={() => { setRefus(v.id); setMotif(""); }} className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-red-300 text-red-700"><X className="w-4 h-4" />Refuser</button>
                    </>
                  )}
                  {!mes && refus === v.id && (
                    <span className="inline-flex items-center gap-1">
                      <input autoFocus value={motif} onChange={(e) => setMotif(e.target.value)} placeholder="Motif du refus" className="border rounded-md px-2 py-1" />
                      <button type="button" disabled={!motif.trim()} onClick={() => decider(v, "refuse", motif)} title="Confirmer le refus" className="p-1 rounded-md bg-red-700 text-white disabled:opacity-50"><Check className="w-4 h-4" /></button>
                      <button type="button" onClick={() => setRefus(null)} title="Abandonner" className="p-1 rounded-md border"><X className="w-4 h-4" /></button>
                    </span>
                  )}
                  {!mes && v.statut !== "en_attente" && (v.commentaire || v.decide_par || "")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Lot 139 — Affecter des clients à un collaborateur : il ne voit et ne traite alors que ceux-là, et son travail passe au visa du DG.
import React, { useState } from "react";
import { UserCheck, Save, X, Search } from "lucide-react";
import { toast } from "sonner";
import { apiClient, extractError } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const EXEMPTES = ["superviseur", "dg", "direction", "administrateur"];
const normaliser = (s) => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export default function AffecterClients({ compte }) {
  const { user } = useAuth();
  const roles = user?.roles || [];
  const [ouvert, setOuvert] = useState(false);
  const [fiche, setFiche] = useState(null);
  const [choisis, setChoisis] = useState(new Set());
  const [restreint, setRestreint] = useState(true);
  const [modifie, setModifie] = useState(false);
  const [recherche, setRecherche] = useState("");

  if (!roles.some((r) => EXEMPTES.includes(r)) || (compte.roles || []).some((r) => EXEMPTES.includes(r))) return null;

  const ouvrir = async () => {
    setOuvert(true); setFiche(null); setModifie(false); setRecherche("");
    try {
      const { data } = await apiClient.get(`/suivi/agents/${compte.id}`);
      setFiche(data);
      setChoisis(new Set(data.affectes));
      setRestreint(data.restreint || data.affectes.length === 0);
    } catch (err) {
      toast.error(extractError(err, "Lecture impossible"));
      setOuvert(false);
    }
  };
  const basculer = (id) => {
    const n = new Set(choisis);
    if (n.has(id)) n.delete(id); else n.add(id);
    setChoisis(n); setModifie(true);
  };
  const enregistrer = async () => {
    toast.info("Enregistrement en cours…");
    try {
      const { data } = await apiClient.put(`/suivi/agents/${compte.id}`, { clients: [...choisis], restreint });
      toast.success(data.restreint ? `${data.affectes} client(s) affecté(s), suivi limité` : "Suivi non limité : tous les clients restent accessibles");
      setOuvert(false);
    } catch (err) {
      toast.error(extractError(err, "Enregistrement impossible"));
    }
  };
  const visibles = (fiche?.clients || []).filter((c) => normaliser(c.nom).includes(normaliser(recherche)));

  return (
    <>
      <button type="button" onClick={ouvrir} title="Affecter des clients" aria-label="Affecter des clients"
        className="inline-flex items-center justify-center w-8 h-8 mr-1 rounded-md border border-emerald-300 text-emerald-700 hover:bg-emerald-50 align-middle"
        data-testid={`affecter-${compte.id}`}>
        <UserCheck className="w-4 h-4" />
      </button>
      <Dialog open={ouvert} onOpenChange={setOuvert}>
        <DialogContent className="max-w-md max-h-[85dvh] overflow-y-auto text-left whitespace-normal">
          <DialogHeader><DialogTitle>Clients suivis par {compte.full_name}</DialogTitle></DialogHeader>
          {!fiche && <div className="text-sm text-muted-foreground">Chargement…</div>}
          {fiche && (
            <div className="space-y-3">
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={restreint} onChange={(e) => { setRestreint(e.target.checked); setModifie(true); }} />
                <span>Limiter aux clients cochés. Ses traitements attendront le visa du DG.</span>
              </label>
              <div className="relative">
                <Search className="w-4 h-4 absolute left-2 top-2.5 text-muted-foreground" />
                <input value={recherche} onChange={(e) => setRecherche(e.target.value)} placeholder="Rechercher un client"
                  className="w-full border rounded-md pl-8 pr-2 py-2 text-sm" />
              </div>
              <div className="max-h-64 overflow-y-auto border rounded-md divide-y">
                {visibles.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 px-3 py-2 text-sm cursor-pointer">
                    <input type="checkbox" checked={choisis.has(c.id)} onChange={() => basculer(c.id)} />{c.nom}
                  </label>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-sm">{choisis.size} client(s)</span>
                {modifie && <span className="text-xs text-amber-700">Modifié, non enregistré</span>}
                <button type="button" onClick={() => setOuvert(false)} className="ml-auto inline-flex items-center gap-1 px-3 py-2 text-sm border rounded-md"><X className="w-4 h-4" />Fermer</button>
                <button type="button" onClick={enregistrer} disabled={!modifie} className="inline-flex items-center gap-1 px-3 py-2 text-sm rounded-md bg-[#0F6B4A] text-white disabled:opacity-50"><Save className="w-4 h-4" />Enregistrer</button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

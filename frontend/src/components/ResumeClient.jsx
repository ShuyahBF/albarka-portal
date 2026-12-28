// Lot 139 — Tableau de bord du client : tout ce qui le concerne, rangé par état, en un coup d'œil.
import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Hourglass, Loader, CheckCircle2, BadgeCheck, CalendarClock, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { apiClient, extractError } from "@/lib/api";

const ETATS = [
  ["attente", "En attente", Hourglass, "text-amber-700"],
  ["cours", "En cours", Loader, "text-blue-700"],
  ["termines", "Terminés", CheckCircle2, "text-emerald-700"],
  ["valides", "Validés", BadgeCheck, "text-[#0F6B4A]"],
  ["programmes", "Programmés", CalendarClock, "text-violet-700"],
];

export default function ResumeClient() {
  const [lignes, setLignes] = useState(null);
  const charger = useCallback(async (annoncer) => {
    if (annoncer) toast.info("Actualisation en cours…");
    try {
      const { data } = await apiClient.get("/dashboard/resume-client");
      setLignes(data.lignes);
      if (annoncer) toast.success("Résumé actualisé");
    } catch (err) {
      setLignes([]);
      toast.error(extractError(err, "Résumé indisponible"));
    }
  }, []);
  useEffect(() => { charger(false); }, [charger]);
  if (!lignes || lignes.length === 0) return null;
  const total = (e) => lignes.reduce((s, l) => s + (l[e] || 0), 0);

  return (
    <div className="albarka-card p-5" data-testid="resume-client">
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-display text-xl">Mon Suivi</h2>
        <button type="button" onClick={() => charger(true)} className="inline-flex items-center gap-1 border rounded-md px-3 py-2 text-sm">
          <RefreshCw className="w-4 h-4" />Actualiser
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b">
              <th className="p-2 text-left">Rubrique</th>
              {ETATS.map(([cle, titre, Icone, couleur]) => (
                <th key={cle} className="p-2 text-right whitespace-nowrap">
                  <span className={`inline-flex items-center gap-1 ${couleur}`}><Icone className="w-4 h-4" />{titre}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lignes.map((l) => (
              <tr key={l.rubrique} className="border-b">
                <td className="p-2"><Link to={l.lien} className="text-blue-800 underline-offset-2 hover:underline">{l.rubrique}</Link></td>
                {ETATS.map(([cle, , , couleur]) => (
                  <td key={cle} className={`p-2 text-right tabular-nums ${l[cle] ? `font-semibold ${couleur}` : "text-muted-foreground"}`}>{l[cle] ?? "—"}</td>
                ))}
              </tr>
            ))}
            <tr className="font-semibold">
              <td className="p-2">{lignes.length} rubrique(s)</td>
              {ETATS.map(([cle]) => <td key={cle} className="p-2 text-right tabular-nums">{total(cle)}</td>)}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

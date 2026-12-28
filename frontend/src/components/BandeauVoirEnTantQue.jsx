// Lot 139 — Bandeau rouge permanent de la session « Voir en tant que » (même principe que SAWALI) :
// nom de la personne, heure de fin, case « Lecture seule » (cochée au départ) et « Revenir à mon compte ».
import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { Eye, LogOut } from "lucide-react";
import { apiClient, extractError, infoVue, quitterVue, CLE_VUE_INFO } from "@/lib/api";

export default function BandeauVoirEnTantQue() {
  const [info, setInfo] = useState(() => infoVue());

  // Retour automatique à son compte à l'heure de fin
  useEffect(() => {
    if (!info?.expire_le) return undefined;
    const t = setTimeout(quitterVue, Math.max(0, new Date(info.expire_le).getTime() - Date.now()));
    return () => clearTimeout(t);
  }, [info?.expire_le]);

  if (!info) return null;

  const changerMode = async (e) => {
    const ro = e.target.checked;
    try {
      await apiClient.post("/voir-en-tant-que/mode", { ro });
      const nouveau = { ...info, ro };
      sessionStorage.setItem(CLE_VUE_INFO, JSON.stringify(nouveau));
      setInfo(nouveau);
      toast.success(ro ? "Lecture seule activée" : "Actions autorisées (enregistrées au journal)");
    } catch (err) {
      toast.error(extractError(err, "Changement de mode impossible"));
    }
  };

  const revenir = async () => {
    try { await apiClient.post("/voir-en-tant-que/fin"); } catch { /* session déjà close */ }
    quitterVue();
  };

  return (
    <div role="alert" data-testid="bandeau-voir-en-tant-que"
      className="fixed bottom-0 inset-x-0 z-[10000] bg-red-700 text-white shadow-lg px-4 py-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
      <span className="inline-flex items-center gap-2 font-semibold min-w-0">
        <Eye className="w-4 h-4 shrink-0" />
        Vous voyez le portail en tant que {info.cible_nom} — jusqu'à{" "}
        {new Date(info.expire_le).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}
      </span>
      <label className="inline-flex items-center gap-2 cursor-pointer select-none" title="Décochez pour agir à sa place">
        <input type="checkbox" checked={info.ro !== false} onChange={changerMode} className="h-4 w-4 accent-white" data-testid="bandeau-lecture-seule" />
        Lecture seule <span className="text-white/70">(enregistré automatiquement)</span>
      </label>
      <button type="button" onClick={revenir} data-testid="bandeau-revenir"
        className="ml-auto inline-flex items-center gap-1.5 rounded-md bg-white text-red-700 px-3 py-1.5 font-semibold">
        <LogOut className="w-4 h-4" /> Revenir à mon compte
      </button>
    </div>
  );
}

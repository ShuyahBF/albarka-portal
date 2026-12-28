// Lot 139 — Pictogramme « œil » : voir le portail et agir comme ce client ou ce collaborateur (DG et super-admin).
import React from "react";
import { Eye } from "lucide-react";
import { toast } from "sonner";
import { apiClient, extractError, CLE_VUE_JETON, CLE_VUE_INFO } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";

export default function BoutonVoirComme({ compte }) {
  const { user } = useAuth();
  const roles = user?.roles || [];
  const permis = roles.includes("dg") || roles.includes("superviseur");
  if (!permis || compte.id === user?.id || (compte.roles || []).includes("superviseur")) return null;
  const nom = compte.company || compte.full_name || compte.email;

  const ouvrir = async () => {
    if (!window.confirm(`Voir le portail en tant que « ${nom} » pendant 30 minutes ?\n\nLecture seule au départ (décochable dans le bandeau rouge). Tout est enregistré au journal.`)) return;
    toast.info("Ouverture en cours…");
    try {
      const { data } = await apiClient.post(`/voir-en-tant-que/${compte.id}`);
      sessionStorage.setItem(CLE_VUE_JETON, data.access_token);
      sessionStorage.setItem(CLE_VUE_INFO, JSON.stringify({ cible_nom: data.cible.nom, expire_le: data.expire_le, ro: true, retour: window.location.pathname }));
      window.location.href = data.accueil;
    } catch (err) {
      toast.error(extractError(err, "Ouverture impossible"));
    }
  };

  return (
    <button type="button" onClick={ouvrir} title={`Voir en tant que ${nom}`} aria-label={`Voir en tant que ${nom}`}
      className="inline-flex items-center justify-center w-8 h-8 mr-1 rounded-md border border-blue-300 text-blue-700 hover:bg-blue-50 align-middle"
      data-testid={`voir-comme-${compte.id}`}>
      <Eye className="w-4 h-4" />
    </button>
  );
}

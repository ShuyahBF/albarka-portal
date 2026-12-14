/*
  Lots 121-122 — Page « Demandes à SAWALI » : niveau de réalisation de la plateforme et liste de vérification.
  Lot 122 : les points cochés par le cabinet dans le formulaire de vérification apparaissent « signalés » (violet) et sont listés ;
  la liste de vérification complète s'ouvre ou se télécharge depuis ce bloc.
  Le graphique est dessiné à partir des chiffres du serveur (GET /demandes-sawali/niveau-realisation) ;
  la page HTML autonome (GET …/niveau-realisation/page) s'ouvre dans un nouvel onglet ou se télécharge.
  Tout passe par la connexion : mêmes droits que la page (DG, Direction, Secrétariat, super-admin).
*/
import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { BarChart3, ClipboardCheck, Download, ExternalLink, Flag, RefreshCw } from "lucide-react";
import { apiClient, extractError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { NIVEAUX, dateFr, largeur, phraseVerification, segments } from "@/lib/niveauRealisation";

// Les deux pages HTML servies par le serveur (avec la connexion) : chemin et nom du fichier téléchargé
const PAGES = {
  graphique: { chemin: "/demandes-sawali/niveau-realisation/page", fichier: "albarka-niveau-de-realisation.html" },
  liste: { chemin: "/demandes-sawali/liste-verification/page", fichier: "albarka-liste-de-verification.html" },
};

// Une barre empilée : un segment par niveau, séparés par un mince espace
function Barre({ ligne, haute }) {
  return (
    <div className={`flex gap-0.5 ${haute ? "h-7" : "h-4"}`}>
      {segments(ligne).map((s) => (
        <div key={s.cle} title={`${s.libelle} : ${s.nombre} sur ${ligne.total}`} style={{ flex: `${s.nombre} 0 0` }}
          className={`${s.fond} ${s.texte} min-w-[6px] rounded-sm flex items-center px-2 text-xs font-semibold whitespace-nowrap overflow-hidden`}>
          {haute && s.cle === "en_ligne" ? `${s.nombre} sur ${ligne.total}` : ""}
        </div>
      ))}
    </div>
  );
}

export default function NiveauRealisation() {
  const [data, setData] = useState(null);
  const [occupe, setOccupe] = useState(false);

  // Lecture des chiffres ; « bavard » = demandée par le bouton Actualiser (toasts « en cours » puis résultat)
  const charger = useCallback(async (bavard) => {
    const attente = bavard ? toast.loading("Actualisation du niveau de réalisation en cours…") : null;
    setOccupe(true);
    try {
      const { data: d } = await apiClient.get("/demandes-sawali/niveau-realisation");
      setData(d);
      if (bavard) toast.success(`Niveau de réalisation relu : ${d.pourcentage} % (${d.ensemble.en_ligne} sur ${d.ensemble.total}), ${d.sections.length} domaines.`, { id: attente });
    } catch (e) {
      if (bavard) toast.error(extractError(e), { id: attente });
    } finally { setOccupe(false); }
  }, []);
  useEffect(() => { charger(false); }, [charger]);

  // Page HTML : lue avec la connexion, puis ouverte (onglet préparé AVANT la lecture, sinon le navigateur le bloque) ou téléchargée
  const page = async (quoi, telecharger) => {
    const { chemin, fichier } = PAGES[quoi];
    const onglet = telecharger ? null : window.open("", "_blank");
    const attente = toast.loading(telecharger ? "Téléchargement de la page en cours…" : "Ouverture de la page en cours…");
    try {
      const { data: blob } = await apiClient.get(chemin, { responseType: "blob" });
      const url = URL.createObjectURL(new Blob([blob], { type: "text/html" }));
      if (telecharger) {
        const a = document.createElement("a");
        a.href = url; a.download = fichier; document.body.appendChild(a); a.click(); a.remove();
        toast.success(`Page enregistrée : ${fichier}`, { id: attente });
      } else if (onglet) {
        onglet.location.href = url;
        toast.success("Page ouverte dans un nouvel onglet.", { id: attente });
      } else {
        toast.error("Le navigateur a bloqué le nouvel onglet : utilisez « Télécharger ».", { id: attente });
      }
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      if (onglet) onglet.close();
      toast.error(extractError(e), { id: attente });
    }
  };

  if (!data) return null;   // chiffres pas encore lus (ou indisponibles) : la page des demandes reste utilisable
  const e = data.ensemble;
  const v = data.verification || {};
  const signales = v.signales || [];
  return (
    <details open className="rounded-lg border border-l-4 border-l-[#0F6B4A] p-3" data-testid="niveau-realisation">
      <summary className="cursor-pointer font-semibold flex items-center gap-2">
        <BarChart3 className="w-4 h-4 text-[#0F6B4A]" /> Niveau de réalisation de la plateforme : <span className="text-green-700">{data.pourcentage} %</span>
      </summary>
      <div className="mt-3 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-4xl font-semibold tabular-nums" data-testid="niveau-pourcentage">{data.pourcentage} %</div>
            <div className="text-sm">des {e.total} fonctionnalités recensées sont réalisées et en ligne</div>
            <div className="text-xs text-muted-foreground">État des lieux du {dateFr(data.etabli_le)} · version {data.version} · lot {data.lot}</div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => charger(true)} disabled={occupe} data-testid="niveau-actualiser"><RefreshCw className="w-4 h-4 mr-1" /> Actualiser</Button>
            <Button size="sm" className="bg-[#0F6B4A] hover:bg-[#0A4E36] text-white" onClick={() => page("graphique", false)} data-testid="niveau-ouvrir"><ExternalLink className="w-4 h-4 mr-1" /> Ouvrir la page HTML</Button>
            <Button variant="outline" size="sm" onClick={() => page("graphique", true)} data-testid="niveau-telecharger"><Download className="w-4 h-4 mr-1" /> Télécharger</Button>
          </div>
        </div>

        {/* Barre d'ensemble et légende (pictogramme + libellé + nombre) */}
        <Barre ligne={e} haute />
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {NIVEAUX.map((n) => (
            <span key={n.cle} className="inline-flex items-center gap-1.5">
              <i className={`${n.fond} w-3 h-3 rounded-sm inline-block`} /> {n.picto} {n.libelle} — <b>{e[n.cle]}</b>
            </span>
          )).filter((_, i) => NIVEAUX[i].cle !== "signale" || e.signale > 0)}
        </div>

        {/* Détail par domaine : la longueur de la barre suit le nombre de fonctionnalités du domaine */}
        <div className="space-y-1.5" data-testid="niveau-domaines">
          {data.sections.map((s) => (
            <div key={s.numero} className="grid grid-cols-1 sm:grid-cols-[minmax(150px,280px)_1fr_80px] gap-x-3 gap-y-0.5 items-center">
              <div className="text-sm">{s.numero}. {s.nom}</div>
              <div className="border-l border-gray-300 py-0.5"><div style={{ width: `${largeur(s, data.sections)}%` }} className="min-w-[8px]"><Barre ligne={s} /></div></div>
              <div className={`text-sm tabular-nums sm:text-right ${s.en_ligne === s.total ? "text-green-700" : "text-orange-700"}`}>{s.en_ligne} sur {s.total}</div>
            </div>
          ))}
        </div>
        {/* Lot 122 — vérification par le cabinet : état, points signalés, liste de vérification à ouvrir */}
        <div className="rounded-lg border border-l-4 border-l-violet-600 p-3 space-y-2" data-testid="niveau-verification">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold flex items-center gap-2"><ClipboardCheck className="w-4 h-4 text-violet-700" /> Vérification par le cabinet</div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" className="bg-violet-700 hover:bg-violet-800 text-white" onClick={() => page("liste", false)} data-testid="liste-ouvrir"><ExternalLink className="w-4 h-4 mr-1" /> Ouvrir la liste de vérification</Button>
              <Button variant="outline" size="sm" onClick={() => page("liste", true)} data-testid="liste-telecharger"><Download className="w-4 h-4 mr-1" /> Télécharger</Button>
            </div>
          </div>
          <p className="text-sm" data-testid="niveau-phrase">{phraseVerification(v)}</p>
          {signales.length > 0 && (
            <ul className={`space-y-1 text-sm ${signales.length > 12 ? "max-h-72 overflow-y-auto pr-1" : ""}`} data-testid="niveau-signales">
              {signales.map((p) => (
                <li key={p.numero} className="flex gap-2">
                  <Flag className="w-4 h-4 mt-0.5 shrink-0 text-violet-700" />
                  <span><b className="text-violet-800 tabular-nums">{p.numero}</b> {p.libelle} <span className="text-muted-foreground">— {p.domaine}{p.commentaires.length ? ` · ${p.commentaires.join(" · ")}` : ""}</span></span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted-foreground">Le cabinet coche ce qui ne marche pas dans le formulaire de vérification (menu « Formulaires ») ; « Actualiser » reprend ses dernières réponses. La liste de vérification ouverte ici garde sa saisie sur cet appareil seulement.</p>
        </div>
        <p className="text-xs text-muted-foreground">« Réalisé et en ligne » veut dire : écrit et présent dans la version en production. Un point coché par le cabinet dans le formulaire de vérification passe en « signalé ».</p>
      </div>
    </details>
  );
}

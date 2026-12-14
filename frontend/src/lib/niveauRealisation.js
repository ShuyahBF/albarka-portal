/*
  Lots 121-122 — Niveau de réalisation (page « Demandes à SAWALI ») : logique pure du graphique.
  Cinq niveaux (dont « signalé par le cabinet », lot 122), toujours un pictogramme ET un libellé (jamais la couleur seule).
*/
export const NIVEAUX = [
  { cle: "en_ligne", picto: "✔", libelle: "Réalisé et en ligne", fond: "bg-green-600", texte: "text-white" },
  { cle: "signale", picto: "⚑", libelle: "Signalé par le cabinet (peu ou pas fonctionnel)", fond: "bg-violet-600", texte: "text-white" },
  { cle: "bloque", picto: "⚠", libelle: "Réalisé, bloqué par un réglage (e-mails)", fond: "bg-amber-400", texte: "text-black" },
  { cle: "en_partie", picto: "≈", libelle: "Réalisé en partie (rangement à corriger)", fond: "bg-orange-400", texte: "text-black" },
  { cle: "absent", picto: "✖", libelle: "Pas encore réalisé", fond: "bg-red-600", texte: "text-white" },
];

// Segments non vides d'une ligne (domaine ou ensemble), dans l'ordre des niveaux
export function segments(ligne) {
  return NIVEAUX.map((n) => ({ ...n, nombre: Number(ligne?.[n.cle]) || 0 })).filter((s) => s.nombre > 0);
}

// Largeur de la barre d'un domaine, en % du plus grand domaine (la longueur suit le nombre de fonctionnalités)
export function largeur(section, sections) {
  const max = Math.max(1, ...(sections || []).map((s) => Number(s.total) || 0));
  return Math.round((1000 * (Number(section?.total) || 0)) / max) / 10;
}

// « 2026-12-14 » → « 14/12/2026 » (texte inchangé si la date est absente ou mal formée)
export function dateFr(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || "");
}

// Phrase d'état de la vérification par le cabinet (lot 122)
export function phraseVerification(v) {
  if (!v || !v.formulaire) return "Le formulaire de vérification n'est pas encore arrivé dans « Formulaires ».";
  if (!v.reponses) return `Aucune réponse au formulaire ${v.formulaire.numero || ""} pour l'instant : les chiffres sont l'estimation de SAWALI.`;
  const n = (v.signales || []).length;
  return `Mis à jour d'après ${v.reponses} réponse(s) au formulaire ${v.formulaire.numero || ""}${v.derniere_le ? `, la dernière le ${dateFr(v.derniere_le)}` : ""} : ${n} point(s) signalé(s).`;
}

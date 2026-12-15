/** @jest-environment jsdom */
// Lot 124 — configurateur de coûts : la page affiche les lignes reçues du serveur et recalcule
// le coût (prix de revient × (1 + marge / 100)) dès que la marge change, sans rien enregistrer.
import React from "react";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";

// Serveur, toasts et composants d'interface remplacés par des doublures simples
const mockGet = jest.fn();
const mockPut = jest.fn();
const mockPost = jest.fn();
const mockDelete = jest.fn();
jest.mock("@/lib/api", () => ({ apiClient: { get: (...a) => mockGet(...a), put: (...a) => mockPut(...a), post: (...a) => mockPost(...a), delete: (...a) => mockDelete(...a) }, extractError: (e, f) => f || "erreur" }), { virtual: true });
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn(), loading: jest.fn(() => "t") } }), { virtual: true });
jest.mock("@/components/ui/button", () => ({ Button: ({ children, ...p }) => <button {...p}>{children}</button> }), { virtual: true });
jest.mock("@/components/ui/dialog", () => {
  const Boite = ({ children }) => <div>{children}</div>;
  return { Dialog: ({ open, children }) => (open ? <div>{children}</div> : null), DialogContent: Boite, DialogHeader: Boite, DialogTitle: Boite, DialogDescription: Boite, DialogFooter: Boite };
}, { virtual: true });
// Le calcul n'est PAS doublé : la page utilise la vraie bibliothèque (jest ne connaît pas l'alias « @ »)
jest.mock("@/lib/configurateurCouts", () => jest.requireActual("../../lib/configurateurCouts"), { virtual: true });

import ConfigurateurCouts from "./ConfigurateurCouts";

// Configuration d'essai : une ligne d'investissement et une ligne mensuelle d'hébergement
const CONFIG = { titre: "Essai", agents: 3, clients: 60, pieces: 3000, marge: 0, mois: 12, lignes: [
  { id: "a", categorie: "Matériel de terrain", intitule: "Scanner", quantite: 3, prix_revient: 300000, periodicite: "unique" },
  { id: "b", categorie: "Hébergement", intitule: "Render", quantite: 1, prix_revient: 18000, periodicite: "mensuel" },
] };

const ONGLETS = [{ numero: 1, nom: "Scénario 1" }, { numero: 2, nom: "Montée en charge" }, { numero: 3, nom: "Scénario 3" }];

// Remplit un champ contrôlé par React (la valeur passe par le mutateur natif, puis l'événement « input »)
const saisir = (champ, valeur) => act(() => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(champ), "value").set.call(champ, valeur);
  champ.dispatchEvent(new Event("input", { bubbles: true }));
});

test("les lignes s'affichent avec leurs totaux, et la marge recalcule le coût", async () => {
  mockGet.mockResolvedValue({ data: { configuration: CONFIG, scenario: 1, scenarios: ONGLETS, categories: [{ nom: "Assurance", lignes: 0 }, { nom: "Hébergement", lignes: 3 }, { nom: "Matériel de terrain", lignes: 3 }] } });
  const conteneur = document.createElement("div"); document.body.appendChild(conteneur);
  const racine = createRoot(conteneur);
  await act(async () => { racine.render(<ConfigurateurCouts parametrage />); });
  await act(() => new Promise((r) => setTimeout(r, 30)));
  const texte = () => conteneur.textContent.replace(/[  ]/g, " ");
  // Sans marge : 3 × 300 000 = 900 000 ; récurrent 18 000 × 12 = 216 000 ; global 1 116 000
  expect(texte()).toContain("Scanner");
  expect(texte()).toContain("Hébergement");
  expect(texte()).toContain("900 000");
  expect(texte()).toContain("1 116 000");
  // Lot 132 : « Copier vers… » propose les AUTRES scénarios et envoie la copie après confirmation
  const liste = conteneur.querySelector('[data-testid="configurateur-copier"]');
  expect([...liste.options].map((o) => o.value)).toEqual(["", "2", "3"]);
  window.confirm = jest.fn(() => true);
  mockPost.mockResolvedValue({ data: { scenarios: ONGLETS, categories: [{ nom: "Assurance", lignes: 0 }, { nom: "Hébergement", lignes: 3 }, { nom: "Matériel de terrain", lignes: 3 }] } });
  await act(async () => { liste.value = "3"; liste.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(window.confirm).toHaveBeenCalled();
  expect(mockPost).toHaveBeenCalledWith("/admin/configurateur-couts/copier", null, { params: { source: 1, cible: 3 } });
  // Marge de 25 % : coût du scanner 375 000, total 1 125 000
  await saisir(conteneur.querySelector('[data-testid="configurateur-marge"]'), "25");
  expect(texte()).toContain("375 000");
  expect(texte()).toContain("1 125 000");
  expect(texte()).toContain("Modifié, non enregistré");
  // Lot 131 : fenêtre « Catégories » — liste, ajout, renommage (les lignes affichées suivent), suppression réservée aux libres
  await act(async () => { conteneur.querySelector('[data-testid="configurateur-categories-bouton"]').click(); });
  const lignesCats = () => [...conteneur.querySelectorAll('[data-testid="categories-tableau"] tbody tr')];
  expect(lignesCats().map((tr) => tr.querySelector("td").textContent)).toEqual(["Assurance", "Hébergement", "Matériel de terrain"]);
  expect(conteneur.querySelector('[aria-label="Supprimer Hébergement"]').disabled).toBe(true);     // utilisée par des lignes
  expect(conteneur.querySelector('[aria-label="Supprimer Assurance"]').disabled).toBe(false);
  mockPost.mockResolvedValue({ data: { categories: [{ nom: "Assurance", lignes: 0 }, { nom: "Déplacements", lignes: 0 }, { nom: "Hébergement", lignes: 3 }, { nom: "Matériel de terrain", lignes: 3 }] } });
  await saisir(conteneur.querySelector('[data-testid="categorie-nouvelle"]'), "Déplacements");
  await act(async () => { conteneur.querySelector('[data-testid="categorie-ajouter"]').click(); });
  expect(mockPost).toHaveBeenCalledWith("/admin/configurateur-couts/categories", { nom: "Déplacements" });
  expect(lignesCats().length).toBe(4);
  mockPut.mockResolvedValue({ data: { categories: [{ nom: "Assurance", lignes: 0 }, { nom: "Déplacements", lignes: 0 }, { nom: "Infrastructure", lignes: 3 }, { nom: "Matériel de terrain", lignes: 3 }] } });
  await act(async () => { conteneur.querySelector('[aria-label="Renommer Hébergement"]').click(); });
  await saisir(conteneur.querySelector('[data-testid="categorie-renommage"]'), "Infrastructure");
  await act(async () => { conteneur.querySelector('[aria-label="Valider le nouveau nom"]').click(); });
  expect(mockPut).toHaveBeenCalledWith("/admin/configurateur-couts/categories", { ancien: "Hébergement", nom: "Infrastructure" });
  expect(conteneur.querySelector('[data-testid="configurateur-tableau-mensuel"]').textContent).toContain("Infrastructure");
  expect(conteneur.querySelector('[data-testid="configurateur-tableau-mensuel"]').textContent).not.toContain("Hébergement");
  act(() => racine.unmount());
});

test("lots 125 et 126 — le DG consulte : prix total de chaque ligne, ni prix de revient, ni marge, ni saisie", async () => {
  // Réponse du serveur pour le DG : montants déjà calculés, sans prix de revient ni marge
  mockGet.mockResolvedValue({ data: { acces: "consultation", scenario: 1, scenarios: ONGLETS, configuration: { titre: "Essai", nom: "Scénario 1", mois: 12, agents: 3, clients: 60, pieces: 3000 },
    calcul: { mois: 12, global: { initial: 1125000, mensuel: 22500, recurrent: 270000, total: 1395000 }, sections: [
      { periodicite: "unique", titre: "Investissement initial", total: 1125000, lignes: [{ id: "a", categorie: "Matériel de terrain", intitule: "Scanner", quantite: 3, total: 1125000 }] },
      { periodicite: "mensuel", titre: "Coûts récurrents, par mois", total: 22500, lignes: [{ id: "b", categorie: "Hébergement", intitule: "Render", quantite: 1, total: 22500 }] },
    ] } } });
  const conteneur = document.createElement("div"); document.body.appendChild(conteneur);
  const racine = createRoot(conteneur);
  await act(async () => { racine.render(<ConfigurateurCouts />); });
  await act(() => new Promise((r) => setTimeout(r, 30)));
  const texte = conteneur.textContent.replace(/[\u202f\u00a0]/g, " ");
  // Lot 127 : l'écran du portail demande la consultation au serveur (même pour le super admin)
  expect(mockGet).toHaveBeenLastCalledWith("/admin/configurateur-couts", { params: { vue: "consultation", scenario: 1 } });
  expect(texte).toContain("Scanner");
  expect(texte).toContain("Prix total");
  expect(texte).toContain("1 125 000");
  expect(conteneur.querySelectorAll('[data-testid="configurateur-tableau-unique"] thead th').length).toBe(4);   // catégorie, intitulé, quantité, prix total
  expect(texte).toContain("1 395 000");
  // Rien de la partie interne
  expect(texte).not.toContain("Prix de revient");
  expect(texte.toLowerCase()).not.toContain("marge");
  expect(conteneur.querySelector('[data-testid="configurateur-marge"]')).toBeNull();
  expect(conteneur.querySelector('[data-testid="configurateur-enregistrer"]')).toBeNull();
  expect(texte).not.toContain("Nouvelle ligne");
  expect(conteneur.querySelector('[aria-label^="Modifier"]')).toBeNull();
  // Il reste l'impression et les trois onglets de scénario (lot 129)
  expect([...conteneur.querySelectorAll("button")].map((b) => b.textContent.trim())).toEqual(["Imprimer", "Scénario 1", "Montée en charge", "Scénario 3", "Graphiques"]);
  // Lot 128 : la mention sous le titre (titre du chiffrage, formule) n'est pas affichée en consultation
  expect(texte).not.toContain("Essai");
  expect(texte).not.toContain("Montants en FCFA");
  // Lot 128 : le bloc d'hypothèses porte durée, agents et pièces ; changer une valeur relance le calcul du serveur
  expect(conteneur.querySelector('[data-testid="essai-mois"]').value).toBe("12");
  expect(conteneur.querySelector('[data-testid="essai-pieces"]').value).toBe("3000");
  mockGet.mockClear();
  mockGet.mockResolvedValue({ data: { calcul: { mois: 12, global: { initial: 1875000, mensuel: 22500, recurrent: 270000, total: 2145000 }, sections: [
    { periodicite: "unique", titre: "Investissement initial", total: 1875000, lignes: [{ id: "a", categorie: "Matériel de terrain", intitule: "Scanner", quantite: 5, total: 1875000 }] },
    { periodicite: "mensuel", titre: "Coûts récurrents, par mois", total: 22500, lignes: [] }] } } });
  await saisir(conteneur.querySelector('[data-testid="essai-agents"]'), "5");
  await act(() => new Promise((r) => setTimeout(r, 450)));
  expect(mockGet).toHaveBeenCalledWith("/admin/configurateur-couts", { params: { vue: "consultation", scenario: 1, agents: 5, clients: 60, pieces: 3000, mois: 12 } });
  expect(conteneur.textContent.replace(/[\u202f\u00a0]/g, " ")).toContain("2 145 000");
  expect(conteneur.textContent).toContain("Modifié, non enregistré");
  expect(conteneur.textContent).toContain("Annuler");
  // Lot 129 : le DG règle aussi les clients ; ouvrir un autre onglet lit CE scénario, et le premier garde son essai
  expect(conteneur.querySelector('[data-testid="essai-clients"]').value).toBe("60");
  mockGet.mockClear();
  mockGet.mockResolvedValue({ data: { acces: "consultation", scenario: 2, scenarios: ONGLETS, configuration: { titre: "Essai", nom: "Montée en charge", mois: 24, agents: 6, clients: 80, pieces: 5000 },
    calcul: { mois: 24, global: { initial: 1, mensuel: 1, recurrent: 24, total: 25 }, sections: [] } } });
  await act(async () => { conteneur.querySelector('[data-testid="scenario-2"]').click(); });
  await act(() => new Promise((r) => setTimeout(r, 30)));
  expect(mockGet).toHaveBeenCalledWith("/admin/configurateur-couts", { params: { vue: "consultation", scenario: 2 } });
  expect(conteneur.querySelector('[data-testid="scenario-2"]').getAttribute("aria-selected")).toBe("true");
  expect(conteneur.querySelector('[data-testid="essai-agents"]').value).toBe("6");                // ses propres hypothèses
  expect(conteneur.querySelector('[data-testid="scenario-1"]').textContent).toContain("•");      // essai en cours sur le scénario 1
  // Lot 130 : de retour sur le scénario 1, le DG enregistre son essai (5 agents) — seules les 4 hypothèses partent
  await act(async () => { conteneur.querySelector('[data-testid="scenario-1"]').click(); });
  await act(() => new Promise((r) => setTimeout(r, 450)));
  expect(conteneur.querySelector('[data-testid="essai-agents"]').value).toBe("5");
  mockPut.mockResolvedValue({ data: { acces: "consultation", scenario: 1, scenarios: ONGLETS, configuration: { titre: "Essai", nom: "Scénario 1", mois: 24, agents: 5, clients: 80, pieces: 5000 },
    calcul: { mois: 24, global: { initial: 7, mensuel: 1, recurrent: 24, total: 31 }, sections: [] } } });
  await act(async () => { conteneur.querySelector('[data-testid="essai-enregistrer"]').click(); });
  expect(mockPut).toHaveBeenCalledWith("/admin/configurateur-couts/hypotheses", { mois: 12, agents: 5, clients: 60, pieces: 3000 }, { params: { scenario: 1 } });
  expect(conteneur.querySelector('[data-testid="essai-enregistrer"]')).toBeNull();                 // plus rien à enregistrer
  expect(conteneur.textContent).not.toContain("Modifié, non enregistré");
  act(() => racine.unmount());
});

test("lot 133 — onglet « Graphiques » : relevé des trois scénarios, choix du graphe, couleur par scénario", async () => {
  // Les graphes eux-mêmes ne se dessinent pas ici (pas de taille d'écran) : on vérifie l'onglet, la liste et le tableau
  const RELEVE = [{ numero: 1, nom: "Scénario 1", mois: 12, initial: 900000, mensuel: 18000, recurrent: 216000, total: 1116000 },
    { numero: 2, nom: "Scénario 2", mois: 12, initial: 500000, mensuel: 10000, recurrent: 120000, total: 620000 },
    { numero: 3, nom: "Scénario 3", mois: 24, initial: 100000, mensuel: 5000, recurrent: 120000, total: 220000 }];
  mockGet.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/graphique") ? { scenarios: RELEVE }
    : { acces: "consultation", configuration: { titre: "t", nom: "Scénario 1", mois: 12, agents: 3, clients: 60, pieces: 3000 }, calcul: { mois: 12, sections: [], global: { initial: 900000, mensuel: 18000, recurrent: 216000, total: 1116000 } }, scenario: 1, scenarios: ONGLETS } }));
  const conteneur = document.createElement("div"); document.body.appendChild(conteneur);
  const racine = createRoot(conteneur);
  await act(async () => { racine.render(<ConfigurateurCouts />); });
  await act(() => new Promise((r) => setTimeout(r, 30)));
  expect(conteneur.querySelector('[data-testid="configurateur-graphiques"]')).toBeNull();
  await act(async () => { conteneur.querySelector('[data-testid="onglet-graphiques"]').click(); });
  await act(() => new Promise((r) => setTimeout(r, 30)));
  expect(mockGet).toHaveBeenCalledWith("/admin/configurateur-couts/graphique");
  const texte = () => conteneur.querySelector('[data-testid="graphe-tableau"]').textContent.replace(/[\u00a0\u202f]/g, " ");
  expect(texte()).toContain("1 116 000"); expect(texte()).toContain("620 000"); expect(texte()).toContain("220 000");
  // Liste des graphes et une couleur différente par scénario
  const choix = conteneur.querySelector('[data-testid="graphe-choix"]');
  expect([...choix.options].map((o) => o.value)).toEqual(["ensemble", "barres", "empile", "lignes", "aires", "camembert"]);
  // Lot 134 : la vue d'ensemble (un seul graphique) s'ouvre par défaut ; « Imprimer » écrit une page avec le tableau des valeurs
  expect(choix.value).toBe("ensemble");
  expect(conteneur.querySelector('[data-testid="graphe-ensemble"]')).not.toBeNull();
  const ecrit = jest.fn();
  window.open = jest.fn(() => ({ document: { write: ecrit, close: jest.fn() }, focus: jest.fn(), print: jest.fn() }));
  await act(async () => { conteneur.querySelector('[data-testid="graphe-imprimer"]').click(); });
  expect(ecrit.mock.calls[0][0].replace(/[\u00a0\u202f]/g, " ")).toContain("1 116 000");
  expect(ecrit.mock.calls[0][0]).toContain("Tous les coûts des trois scénarios");
  const couleurs = [...conteneur.querySelectorAll('[data-testid="graphe-legende"] span span')].map((x) => x.style.background);
  expect(new Set(couleurs).size).toBe(3);
  await act(async () => { choix.value = "lignes"; choix.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(conteneur.querySelector('[data-testid="graphe-cumul"]')).not.toBeNull();
  // Retour sur un scénario : les graphiques se ferment
  await act(async () => { conteneur.querySelector('[data-testid="scenario-1"]').click(); });
  expect(conteneur.querySelector('[data-testid="configurateur-graphiques"]')).toBeNull();
  act(() => racine.unmount());
});

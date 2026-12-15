/** @jest-environment jsdom */
// Lot 124 — configurateur de coûts : la page affiche les lignes reçues du serveur et recalcule
// le coût (prix de revient × (1 + marge / 100)) dès que la marge change, sans rien enregistrer.
import React from "react";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";

// Serveur, toasts et composants d'interface remplacés par des doublures simples
const mockGet = jest.fn();
jest.mock("@/lib/api", () => ({ apiClient: { get: (...a) => mockGet(...a), put: jest.fn(), post: jest.fn() }, extractError: (e, f) => f || "erreur" }), { virtual: true });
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
const CONFIG = { titre: "Essai", hypotheses: "3 agents", marge: 0, mois: 12, lignes: [
  { id: "a", categorie: "Matériel de terrain", intitule: "Scanner", quantite: 3, prix_revient: 300000, periodicite: "unique" },
  { id: "b", categorie: "Hébergement", intitule: "Render", quantite: 1, prix_revient: 18000, periodicite: "mensuel" },
] };

// Remplit un champ contrôlé par React (la valeur passe par le mutateur natif, puis l'événement « input »)
const saisir = (champ, valeur) => act(() => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(champ), "value").set.call(champ, valeur);
  champ.dispatchEvent(new Event("input", { bubbles: true }));
});

test("les lignes s'affichent avec leurs totaux, et la marge recalcule le coût", async () => {
  mockGet.mockResolvedValue({ data: { configuration: CONFIG } });
  const conteneur = document.createElement("div"); document.body.appendChild(conteneur);
  const racine = createRoot(conteneur);
  await act(async () => { racine.render(<ConfigurateurCouts />); });
  await act(() => new Promise((r) => setTimeout(r, 30)));
  const texte = () => conteneur.textContent.replace(/[  ]/g, " ");
  // Sans marge : 3 × 300 000 = 900 000 ; récurrent 18 000 × 12 = 216 000 ; global 1 116 000
  expect(texte()).toContain("Scanner");
  expect(texte()).toContain("Hébergement");
  expect(texte()).toContain("900 000");
  expect(texte()).toContain("1 116 000");
  // Marge de 25 % : coût du scanner 375 000, total 1 125 000
  await saisir(conteneur.querySelector('[data-testid="configurateur-marge"]'), "25");
  expect(texte()).toContain("375 000");
  expect(texte()).toContain("1 125 000");
  expect(texte()).toContain("Modifié, non enregistré");
  act(() => racine.unmount());
});

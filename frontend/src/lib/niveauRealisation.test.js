import { dateFr, largeur, phraseVerification, segments } from "./niveauRealisation";

test("segments : seuls les niveaux non vides, dans l'ordre", () => {
  const s = segments({ en_ligne: 11, bloque: 1, en_partie: 0, absent: 2 });
  expect(s.map((x) => [x.cle, x.nombre])).toEqual([["en_ligne", 11], ["bloque", 1], ["absent", 2]]);
  expect(segments(null)).toEqual([]);
});

test("largeur : proportionnelle au plus grand domaine", () => {
  const sections = [{ total: 28 }, { total: 14 }, { total: 0 }];
  expect(largeur(sections[0], sections)).toBe(100);
  expect(largeur(sections[1], sections)).toBe(50);
  expect(largeur(sections[2], sections)).toBe(0);
  expect(largeur({ total: 5 }, [])).toBe(500);   // sans liste : pas de division par zéro
});

test("dateFr", () => {
  expect(dateFr("2026-12-14")).toBe("14/12/2026");
  expect(dateFr("")).toBe("");
});

test("phraseVerification : pas de formulaire, pas de réponse, réponses", () => {
  expect(phraseVerification(null)).toMatch(/pas encore arrivé/);
  expect(phraseVerification({ formulaire: { numero: "FORM-ALBARKA-0004" }, reponses: 0 })).toMatch(/Aucune réponse au formulaire FORM-ALBARKA-0004/);
  expect(phraseVerification({ formulaire: { numero: "F" }, reponses: 2, derniere_le: "2026-12-16T08:00:00", signales: [{}, {}, {}] }))
    .toBe("Mis à jour d'après 2 réponse(s) au formulaire F, la dernière le 16/12/2026 : 3 point(s) signalé(s).");
});

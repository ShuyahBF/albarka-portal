import { dateFr, largeur, segments } from "./niveauRealisation";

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

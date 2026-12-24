// Courses à venir : profil/objectifs.json → courses. La course « du moment » est la première dont la
// date n'est pas passée ; elle est exposée dans objectifs.course, que tous les écrans lisent.
import * as U from "./util.js";

export const RACE_STATUS = { inscrit: "inscrit", a_confirmer: "inscription à confirmer", envisage: "envisagé" };

export function withNextRace(o) {
  if (!Array.isArray(o?.courses)) return o; // ancien format : une seule course, dans objectifs.course
  const today = U.isoDate();
  const upcoming = o.courses.filter((c) => c.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  const course = upcoming[0] || null;
  // Les cibles d'une autre course (ou d'une course passée) ne s'affichent pas sous celle-ci.
  const owned = new Set(o.courses.flatMap((c) => (c.cibles || []).map((x) => x.label)));
  return { ...o, course, upcoming, cibles: [...(course?.cibles || []), ...(o.cibles || []).filter((c) => !owned.has(c.label))] };
}

export const countdown = (c) => {
  const n = U.daysBetween(U.isoDate(), c.date);
  return n === 0 ? "Jour J" : `J-${n}`;
};
// "mer. 3 févr." ou "vers le 10 avr." tant que le jour n'est pas connu.
export const raceDay = (c, long = false) =>
  (c.date_supposee ? `vers le ${U.fmtDay(c.date).split(" ").slice(1).join(" ")}` : U.fmtDay(c.date, long));
// Rien à signaler quand l'inscription est faite.
export const raceDoubt = (c) => (c.statut && c.statut !== "inscrit" ? RACE_STATUS[c.statut] || "" : "");

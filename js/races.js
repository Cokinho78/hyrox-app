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
// « Hyrox Toulouse — Doubles Men » → « Toulouse ».
export const raceCity = (c) => (c.nom || "").split("—")[0].replace(/hyrox/i, "").trim() || "Objectif";

// ---- courses passées (logs de type course_officielle)
export function raceName(l) {
  const w = l.title.replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\bhyrox\b/i, " ").trim().split(/\s+/)[0] || "Course";
  return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
}
// Temps final écrit dans la saisie (« 1h25:00 » ou « 1:25:00 »), sinon la durée.
export function raceTime(l) {
  for (const t of [l.comment, l.text, l.title]) {
    const m = String(t || "").match(/\b(\d)h(\d{2}):(\d{2})\b|\b(\d):(\d{2}):(\d{2})\b/);
    if (m) return m[1] ? `${m[1]}:${m[2]}:${m[3]}` : `${m[4]}:${m[5]}:${m[6]}`;
  }
  return l.duration_min ? `${Math.floor(l.duration_min / 60)} h ${U.pad(l.duration_min % 60)}` : "";
}

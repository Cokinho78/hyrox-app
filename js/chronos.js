// Chronos : temps de course contre temps d'entraînement, station par station.
// Partagé par l'app mobile (onglet Progrès) et la vue ordinateur (Analyses).
//
// Sources, dans hyrox-data :
// - courses : profil/objectifs.json → references (colonnes « Ville JJ/MM (Mixed, Partenaire) ») ;
// - entraînement : champ `station` des logs, sinon temps saisi sur la distance de course (solo) ;
// - estimations pour la prochaine course : profil/objectifs.json → courses, choisie par races.js (format, estim_allure_s_km, estim_stations_s).
import * as U from "./util.js";

export const STATIONS = [
  ["ski_erg", "Ski erg", /ski/i], ["sled_push", "Sled push", /push/i], ["sled_pull", "Sled pull", /pull/i],
  ["burpees_broad_jump", "Burpees", /burpee/i], ["rameur", "Rameur", /rameur|row/i],
  ["farmers_carry", "Farmer", /farmer/i], ["sandbag_lunges", "Fentes", /lunge|fente/i],
  ["wall_balls", "Wall balls", /wall/i],
];
export const FORMATS = [["duo_hommes", "Duo hommes"], ["duo_mixte", "Mixte"], ["solo", "Solo"]];
export const WINDOW_DAYS = 90; // au-delà, un temps d'entraînement ne dit plus la forme du moment
const RACE_KM = 8;
const MIN_RUN_M = 3000; // allure d'entraînement : au moins 3 km de runs mesurés dans la séance

const nameOf = (id) => STATIONS.find(([x]) => x === id)?.[1] || id;
export const isStation = (id) => STATIONS.some(([x]) => x === id);
const day = (iso) => {
  const [, j, m] = U.fmtDay(iso).split(" ");
  return `${j === "1" ? "1er" : j} ${m}`;
};
export const fmtDelta = (d) => (d === 0 ? "0:00" : (d < 0 ? "−" : "+") + U.fmtDuration(Math.abs(d)));
const list = (a) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} et ${a.at(-1)}`);

// "4:29", "50:21*", "~48:00" → secondes.
function secs(v) {
  const m = String(v || "").match(/\d+(?::\d{2})+/);
  return m ? U.parseDuration(m[0]) : null;
}

const items = (log) => (log.blocks || []).filter((b) => !/chauffement/i.test(b.name)).flatMap((b) => b.items || []);

// ---------------------------------------------------------------- données

// Runs mesurés d'une séance : allure moyenne en s/km (vitesse du tapis, sinon temps).
function runPace(log, minMeters = 0) {
  let m = 0;
  let s = 0;
  for (const it of items(log)) {
    if (it.exercise !== "course") continue;
    for (const x of it.sets || []) {
      const t = x.speed_kmh ? (x.distance_m / x.speed_kmh) * 3.6 : x.duration_s;
      if (x.done === false || !x.distance_m || !t) continue;
      m += x.distance_m;
      s += t;
    }
  }
  return m && m >= minMeters ? Math.round((s / m) * 1000) : null;
}

export function races(S) {
  const ref = S.objectifs?.references;
  if (!ref?.segments) return [];
  const logs = S.logs.filter((l) => l.type === "course_officielle");
  return (ref.colonnes || []).map((col, i) => {
    const c = col.match(/^(\S.*?) (\d{2})\/(\d{2}) \((Mixed|Men|Solo)(?:, ([^)]+))?\)$/);
    if (!c) return null; // colonne « Cible » ou illisible
    // La colonne n'a pas l'année : on prend la course du même jour dans les logs.
    const log = logs.filter((l) => l.date.slice(5) === `${c[3]}-${c[2]}`).sort((a, b) => b.date.localeCompare(a.date))[0];
    if (!log) return null;
    const cell = (re) => ref.segments.find((sg) => re.test(sg.segment))?.valeurs?.[i];
    const run = secs(cell(/^run/i));
    const measured = runPace(log);
    return {
      id: log.id, date: log.date, name: c[1], partner: c[5] || null,
      format: { Mixed: "duo_mixte", Men: "duo_hommes", Solo: "solo" }[c[4]],
      times: Object.fromEntries(STATIONS.map(([id, , re]) => [id, secs(cell(re))])),
      pace: measured || (run ? Math.round(run / RACE_KM) : null),
    };
  }).filter(Boolean).sort((a, b) => b.date.localeCompare(a.date));
}

// Tous les temps de station d'entraînement, du plus récent au plus ancien.
export function trainings(S) {
  const out = [];
  for (const l of S.logs) {
    if (l.status === "saute" || !["hyrox", "test"].includes(l.type)) continue;
    for (const it of items(l)) {
      if (!isStation(it.exercise)) continue;
      const base = { id: l.id, date: l.date, station: it.exercise };
      const st = it.station;
      if (st) {
        out.push({ ...base, s: st.duration_s, format: st.format, partner: st.partenaire || null, ok: st.comparable, why: st.raison || "" });
        continue;
      }
      // Séance sans champ `station` : station complète en une série = temps solo.
      const race = S.ex.get(it.exercise)?.race || {};
      const key = race.reps ? "reps" : "distance_m";
      const full = (it.sets || []).filter((x) => x.done !== false && x.duration_s && race[key] && x[key] === race[key]);
      if (!full.length) continue;
      const sled = /^sled/.test(it.exercise);
      out.push({ ...base, s: Math.min(...full.map((x) => x.duration_s)), format: "solo", partner: null, ok: !sled, why: sled ? "Tapis de 7 m" : "" });
    }
  }
  return out.sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id));
}

// Comparaison d'un format : dernière course, meilleurs temps d'entraînement récents, estimation.
export function compare(S, format) {
  const today = U.isoDate();
  const race = races(S).find((r) => r.format === format) || null;
  const from = U.addDays(today, -WINDOW_DAYS);
  const recent = trainings(S).filter((t) => t.format === format && t.date >= from && t.date <= today);
  const next = S.objectifs?.course;
  const target = next?.format === format && next.date >= today ? next : null;
  const rows = STATIONS.map(([id, name]) => {
    const all = recent.filter((t) => t.station === id);
    // Un temps comparable passe toujours devant un temps qui ne l'est pas, même plus rapide.
    const pool = all.some((t) => t.ok) ? all.filter((t) => t.ok) : all;
    const train = pool.reduce((a, t) => (!a || t.s < a.s ? t : a), null);
    const c = race?.times[id] ?? null;
    return {
      id, name, c, train, t: train?.s ?? null, ok: !!train?.ok,
      x: target?.estim_stations_s?.[id] ?? null,
      d: c != null && train?.ok ? train.s - c : null,
    };
  });
  const both = rows.filter((r) => r.d != null);
  const used = rows.filter((r) => r.train).map((r) => r.train);
  const paces = [...new Set(recent.map((t) => t.id))]
    .map((id) => runPace(S.logs.find((l) => l.id === id), MIN_RUN_M)).filter(Boolean);
  return {
    format, race, target, rows, both, used,
    delta: both.length ? both.reduce((a, r) => a + r.d, 0) : null,
    sessions: new Set(used.map((t) => t.id)).size,
    trainPace: paces.length ? Math.min(...paces) : null,
    empty: !race && !used.length,
  };
}

// Format affiché au départ : celui de la prochaine course, sinon le premier qui a des données.
export function defaultFormat(S) {
  const f = S.objectifs?.course?.format;
  if (f && !compare(S, f).empty) return f;
  return FORMATS.find(([id]) => !compare(S, id).empty)?.[0] || "solo";
}

// ---------------------------------------------------------------- morceaux d'affichage communs

// Échelle commune aux 8 stations du format, arrondie à la demi-minute.
function scale(rows) {
  const v = rows.flatMap((r) => [r.c, r.t, r.x]).filter((x) => x != null);
  if (!v.length) return null;
  const lo = Math.floor((Math.min(...v) - 5) / 30) * 30;
  const hi = Math.ceil((Math.max(...v) + 5) / 30) * 30;
  return { lo, hi, pos: (s) => ((s - lo) / (hi - lo)) * 100 };
}

function track(r, sc) {
  if (!sc) return "";
  const p = (s) => sc.pos(s).toFixed(1);
  const bar = r.d != null
    ? `<i class="ch-bar ${r.d > 0 ? "slow" : ""}" style="left:${p(Math.min(r.c, r.t))}%;width:${(sc.pos(Math.max(r.c, r.t)) - sc.pos(Math.min(r.c, r.t))).toFixed(1)}%"></i>` : "";
  return `<span class="ch-track" aria-hidden="true">${bar}
    ${r.x != null ? `<i class="ch-x" style="left:${p(r.x)}%"></i>` : ""}
    ${r.t != null ? `<i class="ch-t ${r.ok ? "" : "nc"}" style="left:${p(r.t)}%"></i>` : ""}
    ${r.c != null ? `<i class="ch-c" style="left:${p(r.c)}%"></i>` : ""}</span>`;
}

function headline(m) {
  if (m.delta != null) {
    const n = m.both.length;
    return [fmtDelta(m.delta), `à l'entraînement, sur ${n > 1 ? `les ${n} stations comparables` : "la seule station comparable"}`, m.delta > 0];
  }
  const t = m.rows.filter((r) => r.t != null);
  if (!m.race && t.length) {
    return [U.fmtDuration(t.reduce((a, r) => a + r.t, 0)),
      `${t.length === 8 ? "pour les 8 stations" : `sur ${t.length} station${t.length > 1 ? "s" : ""}`}, ${m.sessions > 1 ? `mesurées en ${m.sessions} séances` : "en une séance"}`, false];
  }
  return ["–", t.length ? "aucune station comparable à la course" : `aucun chrono d'entraînement depuis ${WINDOW_DAYS} jours`, false];
}

function legend(m) {
  const dates = [...new Set(m.used.map((t) => t.date))].sort();
  const train = !dates.length ? "" : dates.length === 1 ? `Entraînement, ${day(dates[0])}` : `Meilleur à l'entraînement, ${WINDOW_DAYS} jours`;
  return `<div class="ch-legend">
    ${m.race ? `<span><i class="ch-c"></i>${U.esc(m.race.name)}, ${day(m.race.date)}</span>` : ""}
    ${train ? `<span><i class="ch-t"></i>${train}</span>` : ""}
    ${m.rows.some((r) => r.x != null) ? `<span><i class="ch-x"></i>${U.esc(targetName(m.target))}, estimé</span>` : ""}</div>`;
}
const targetName = (course) => String(course?.nom || "Prochaine course").split("—")[0].replace(/hyrox/i, "").trim() || "Prochaine course";

// Phrases sous le tableau : ce qui limite la comparaison.
function notes(m) {
  const out = [];
  const partners = [...new Set(m.used.map((t) => t.partner).filter(Boolean))];
  if (m.race?.partner && partners.length) {
    out.push(partners.length === 1 && partners[0] === m.race.partner ? `Avec ${partners[0]}.`
      : `${m.race.partner} en course, ${list(partners)} à l'entraînement.`);
  }
  if (!m.race) out.push("Aucune course dans ce format.");
  if (m.sessions > 1) out.push(m.race ? `Meilleurs temps pris sur ${m.sessions} séances : plus flatteur qu'une course enchaînée.` : "Sans la fatigue d'une course enchaînée.");
  const why = new Map();
  for (const r of m.rows) {
    if (!r.train || r.ok) continue;
    const k = r.train.why.split(" : ")[0] || "raison non précisée";
    why.set(k, [...(why.get(k) || []), r.name.toLowerCase()]);
  }
  if (why.size) out.push(`En gris, non comparable à une course : ${[...why].map(([k, v]) => `${list(v)} (${k.charAt(0).toLowerCase() + k.slice(1)})`).join(", ")}.`);
  return out.map(U.esc).join(" ");
}

function segHtml(S, format) {
  return `<div class="ch-seg" role="group" aria-label="Format">${FORMATS.map(([id, l]) =>
    `<button type="button" data-chformat="${id}" aria-pressed="${id === format}">${l}</button>`).join("")}</div>`;
}

const tVal = (r) => (r.t == null ? `<span class="ch-none">à tester</span>` : `<span class="${r.ok ? "ch-y" : "ch-none"}">${U.fmtDuration(r.t)}</span>`);
const dVal = (r) => (r.d == null ? "" : `<span class="${r.d > 0 ? "ch-slow" : "ch-y"}">${fmtDelta(r.d)}</span>`);

// ---------------------------------------------------------------- mobile

export function chronosView(S, format) {
  const m = compare(S, format);
  if (m.empty) return `${segHtml(S, format)}<p class="empty">Aucun chrono dans ce format pour l'instant.</p>`;
  const [big, phrase, slow] = headline(m);
  const sc = scale(m.rows);
  return `${segHtml(S, format)}
    <div class="ch-head"><strong class="${slow ? "ch-slow" : "ch-y"}">${big}</strong><span>${phrase}</span></div>
    ${legend(m)}
    <div class="ch-rows">
      ${m.race?.pace || m.trainPace ? `<div class="ch-row ch-run"><span class="ch-line"><b>Course à pied, par km</b>
        <span class="ch-nums"><span>${m.race?.pace ? U.fmtDuration(m.race.pace) : ""}</span><span class="ch-y">${m.trainPace ? U.fmtDuration(m.trainPace) : ""}</span><span></span></span></span></div>` : ""}
      ${m.rows.map((r) => `<a class="ch-row" href="#/progress/station/${r.id}"><span class="ch-line"><b>${r.name}</b>
        <span class="ch-nums"><span>${r.c == null ? "" : U.fmtDuration(r.c)}</span>${tVal(r)}<span>${dVal(r)}</span></span></span>${track(r, sc)}</a>`).join("")}
    </div>
    <p class="meta">${notes(m)}</p>`;
}

const FORMAT_SHORT = { solo: "Solo", duo_mixte: "À deux", duo_hommes: "À deux" };

export function stationView(S, id) {
  const name = nameOf(id);
  const rc = races(S).filter((r) => r.times[id] != null)
    .map((r) => ({ id: r.id, date: r.date, s: r.times[id], race: true, name: r.name, partner: r.partner, format: r.format }));
  const tr = trainings(S).filter((t) => t.station === id);
  const all = [...rc, ...tr].sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id));
  const next = S.objectifs?.course;
  const goal = next?.date >= U.isoDate() ? next?.estim_stations_s?.[id] : null;
  const best = (a) => a.reduce((x, y) => (!x || y.s < x.s ? y : x), null);
  const tile = (label, x) => (x ? `<div><span>${label}</span><strong>${U.fmtDuration(x.s)}</strong><span>${x.sub}</span></div>` : "");
  const solo = tr.filter((t) => t.format === "solo");
  const br = best(rc);
  const nc = tr.find((t) => !t.ok);
  const allNc = tr.length && tr.every((t) => !t.ok);
  return `<a class="back" href="#/progress">‹ Chronos</a>
    <h1>${name}</h1>
    ${all.length ? `<div class="stats ch-tiles">
      ${tile("Dernière course", rc[0] && { ...rc[0], sub: `${U.esc(rc[0].name)}, ${day(rc[0].date)}` })}
      ${tile("Record en course", br && { ...br, sub: `${U.esc(br.name)}, ${day(br.date)}` })}
      ${tile("Dernier solo", solo[0] && { ...solo[0], sub: day(solo[0].date) })}
      ${goal ? tile("Estimation", { s: goal, sub: `${U.esc(targetName(next))}, ${day(next.date)}` }) : ""}
    </div>
    ${chart(all, goal, next)}
    ${allNc ? `<p class="meta">Entraînement non comparable à une course (${U.esc(nc.why.split(" : ")[0].replace(/^./, (c) => c.toLowerCase()))}) : à suivre dans le temps seulement.</p>` : ""}
    <div class="ch-rows">${all.map((x) => `<a class="ch-row ch-hist" href="#/log/${encodeURIComponent(x.id)}">
      <span>${day(x.date)}</span><span>${x.race ? `<b>${U.esc(x.name)}</b>${x.partner ? `, avec ${U.esc(x.partner)}` : ", solo"}`
        : `${FORMAT_SHORT[x.format]}${x.partner ? ` avec ${U.esc(x.partner)}` : ""}${!x.ok && !allNc ? `<small>${U.esc(x.why)}</small>` : ""}`}</span>
      <strong>${U.fmtDuration(x.s)}</strong></a>`).join("")}</div>`
    : `<p class="empty">Aucun temps enregistré pour cette station.</p>`}`;
}

// Courbe d'une station : ligne = solo, ronds creux = entraînement à deux, traits blancs = courses.
function chart(all, goal, next) {
  const W = 350;
  const H = 210;
  const L = 36;
  const pts = [...all].reverse();
  const vals = [...pts.map((p) => p.s), ...(goal ? [goal] : [])];
  const span = Math.max(...vals) - Math.min(...vals);
  const step = span > 150 ? 60 : span > 60 ? 30 : 15;
  const lo = Math.floor((Math.min(...vals) - step / 3) / step) * step;
  const hi = Math.ceil((Math.max(...vals) + step / 3) / step) * step;
  const d0 = pts[0].date;
  const days = Math.max(U.daysBetween(d0, pts.at(-1).date), 1);
  const X = (d) => (L + 10 + (U.daysBetween(d0, d) / days) * (W - L - 20)).toFixed(1);
  const Y = (s) => (12 + ((hi - s) / (hi - lo)) * (H - 40)).toFixed(1);
  let g = "";
  for (let s = lo; s <= hi; s += step) g += `<path class="g" d="M${L} ${Y(s)}H${W}"/><text x="0" y="${+Y(s) + 4}">${U.fmtDuration(s)}</text>`;
  // Un mois sur deux si la période dépasse 5 mois.
  const months = [];
  for (let m = U.isoDate(new Date(+d0.slice(0, 4), +d0.slice(5, 7), 1)); m <= pts.at(-1).date; m = U.isoDate(new Date(+m.slice(0, 4), +m.slice(5, 7), 1))) months.push(m);
  const every = Math.ceil(months.length / 5);
  months.forEach((m, i) => { if (i % every === 0) g += `<text x="${X(m)}" y="${H - 4}" text-anchor="middle">${U.fmtDay(m).split(" ")[2]}</text>`; });
  if (goal) g += `<path class="goal" d="M${L} ${Y(goal)}H${W}"/>`;
  const solo = pts.filter((p) => !p.race && p.format === "solo");
  if (solo.length > 1) g += `<path class="solo" d="M${solo.map((p) => `${X(p.date)} ${Y(p.s)}`).join(" L")}"/>`;
  for (const p of pts) {
    const t = `<title>${p.race ? U.esc(p.name) : FORMAT_SHORT[p.format]}, ${day(p.date)} : ${U.fmtDuration(p.s)}</title>`;
    g += p.race ? `<rect class="race" x="${X(p.date) - 2.5}" y="${Y(p.s) - 10}" width="5" height="20" rx="1">${t}</rect>`
      : `<circle class="${p.format === "solo" ? "pt" : "pt duo"}" cx="${X(p.date)}" cy="${Y(p.s)}" r="5">${t}</circle>`;
  }
  const has = (f) => pts.some(f);
  return `<div class="ch-legend">
      ${has((p) => p.race) ? `<span><i class="ch-c"></i>Course</span>` : ""}
      ${has((p) => !p.race && p.format === "solo") ? `<span><i class="ch-t"></i>Entraînement solo</span>` : ""}
      ${has((p) => !p.race && p.format !== "solo") ? `<span><i class="ch-t duo"></i>Entraînement à deux</span>` : ""}
      ${goal ? `<span><i class="ch-goal"></i>${U.esc(targetName(next))}, estimé</span>` : ""}</div>
    <svg class="ch-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Évolution des temps, détail dans la liste">${g}</svg>`;
}

// ---------------------------------------------------------------- ordinateur

export function chronosTable(S, format) {
  const m = compare(S, format);
  const head = `<div class="card-h"><h2>Course contre entraînement</h2>${segHtml(S, format)}</div>`;
  if (m.empty) return `${head}<p class="empty">Aucun chrono dans ce format pour l'instant.</p>`;
  const [big, phrase, slow] = headline(m);
  const sc = scale(m.rows);
  const goals = m.rows.some((r) => r.x != null);
  const cell = (s) => (s == null ? "" : U.fmtDuration(s));
  return `${head}
    <div class="ch-top"><div class="ch-head"><strong class="${slow ? "ch-slow" : "ch-y"}">${big}</strong><span>${phrase}</span></div>
      <div>${legend(m)}<p class="small muted">${notes(m)}</p></div></div>
    <div class="scroll-x"><table class="ch-table"><thead><tr><th>Station</th><th class="ch-wide">${sc ? `${U.fmtDuration(sc.lo)} à ${U.fmtDuration(sc.hi)}` : ""}</th>
      <th>Course</th><th>Entraînement</th><th>Écart</th>${goals ? "<th>Estimé</th>" : ""}</tr></thead><tbody>
      ${m.race?.pace || m.trainPace ? `<tr><td>Course à pied</td><td class="ch-wide small muted">Allure moyenne par km</td><td>${cell(m.race?.pace)}</td><td class="ch-y">${cell(m.trainPace)}</td><td></td>${goals ? `<td>${cell(m.target?.estim_allure_s_km)}</td>` : ""}</tr>` : ""}
      ${m.rows.map((r) => `<tr><td>${r.name}</td><td class="ch-wide">${track(r, sc)}</td><td>${cell(r.c)}</td>
        <td>${r.train ? `<a href="#/seance/${encodeURIComponent(r.train.id)}" title="${U.esc(`${day(r.train.date)}${r.train.why ? ` · ${r.train.why}` : ""}`)}">${tVal(r)}</a>` : tVal(r)}</td>
        <td>${dVal(r)}</td>${goals ? `<td>${cell(r.x)}</td>` : ""}</tr>`).join("")}
    </tbody></table></div>`;
}

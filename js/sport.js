// Espace Sport : écrans Aujourd'hui, Semaine et Saison (app mobile).
import * as U from "./util.js";
import { icon } from "./icons.js";
import { countdown, raceDay, raceDoubt, raceCity, raceName, raceTime, RACE_STATUS } from "./races.js";
import { races, fmtDelta } from "./chronos.js";

const today = () => U.isoDate();
const esc = U.esc;
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const fr = (n, d = 1) => String(Math.round(n * 10 ** d) / 10 ** d).replace(".", ",");
const join = (a, sep = ", ") => a.filter(Boolean).join(sep);
const FORMAT = { duo_hommes: "Duo hommes", duo_mixte: "Mixte", solo: "Solo" };
const DONE = { fait: "Faite", modifie: "Modifiée", saute: "Sautée" };

// ---------------------------------------------------------------- libellés

// "Upper A — reprise (matin)" → titre "Upper A", détail "reprise", moment "matin".
export function splitTitle(s) {
  if (s.type === "course_officielle") return { title: `Hyrox ${raceName(s)}`, detail: "", moment: "" };
  const raw = String(s.title || "").replace(/^[^\p{L}\p{N}]+/u, "");
  const moment = raw.match(/(?<!\p{L})(matin|midi ou soir|midi|soir)(?!\p{L})/iu)?.[1].toLowerCase() || "";
  const parts = raw.split(" — ").map((p) => p.replace(/\s*\((matin|midi|soir)\)$/i, "").trim())
    .filter((p) => p && !/^(matin|midi ou soir|midi|soir)$/i.test(p));
  return { title: parts[0] || raw || "Séance", detail: parts.slice(1).join(", "), moment };
}
const dayLabel = (iso) => cap(U.fmtDay(iso).split(" ").slice(0, 2).join(" "));
const dayMonth = (iso) => U.fmtDay(iso).split(" ").slice(1).join(" ");
const rpeOf = (s) => (s.rpe_target && s.rpe_target !== "—" ? `RPE ${s.rpe_target}` : "");
const minutes = (s) => (s.duration_min ? `${s.duration_min} min` : "");
const sessionHref = (s) => `#/session/${encodeURIComponent(s.id)}`;
const logHref = (l) => `#/log/${encodeURIComponent(l.id)}`;
const byPlanId = (S) => new Map(S.logs.filter((l) => l.plan_id).map((l) => [l.plan_id, l]));
const counts = (l) => l.type !== "repos" && l.status !== "saute";

// Séances d'un jour : prévues (avec leur saisie), puis faites hors programme.
function entriesOf(S, iso, byPlan) {
  const planned = S.plan.sessions.filter((s) => s.date === iso).map((s) => ({ s, log: byPlan.get(s.id) || null }));
  const known = new Set(S.plan.sessions.map((s) => s.id));
  const free = S.logs.filter((l) => l.date === iso && !(l.plan_id && known.has(l.plan_id))).map((l) => ({ s: l, log: l }));
  return [...planned, ...free];
}

// ---------------------------------------------------------------- Aujourd'hui

// Nom de la phase sans sa numérotation ni « (provisoire) ».
const phaseName = (p) => p.nom.replace(/\s*\([^)]*\)/g, "").replace(/^phase \d+\s*[—–-]\s*/i, "").replace(" — ", ", ").trim();
function phaseWeek(p, t) {
  const n = Math.ceil((U.daysBetween(p.debut, p.fin) + 1) / 7);
  return `semaine ${Math.floor(U.daysBetween(p.debut, t) / 7) + 1} sur ${n}`;
}
const phaseOn = (S, iso) => (S.objectifs?.phases || []).find((p) => p.debut <= iso && iso <= p.fin);

function hero(S, t) {
  const c = S.objectifs?.course;
  if (!c || c.date < t) return "";
  const j = countdown(c);
  const cible = c.cibles?.[0];
  const ph = phaseOn(S, t);
  const foot = cible ? [cible.label, cible.valeur] : ph ? [cap(phaseWeek(ph, t)), phaseName(ph)] : null;
  return `<a class="race-hero" href="#/goals">
    <span class="rh-t"><b class="rh-j ${j.length > 4 ? "long" : ""}">${j}</b>
      <span class="rh-r"><b>${esc(raceCity(c))}</b>${esc(cap(raceDay(c)))}
        <span>${esc(join([c.format === "duo_hommes" ? "Duo" : FORMAT[c.format], c.partenaire && `avec ${c.partenaire}`], " "))}</span>
        ${raceDoubt(c) ? `<span>${cap(raceDoubt(c))}</span>` : ""}</span></span>
    ${foot ? `<span class="rh-f"><span>${esc(foot[0])}</span><b>${esc(foot[1])}</b></span>` : ""}</a>`;
}

// Bandeau L→D : point plein = faite, cerclé = prévue, orange = à saisir.
function weekStrip(S, t, byPlan) {
  const monday = U.mondayOf(t);
  return `<nav class="wstrip" aria-label="Cette semaine">${["L", "M", "M", "J", "V", "S", "D"].map((l, i) => {
    const d = U.addDays(monday, i);
    const planned = S.plan.sessions.filter((s) => s.date === d && s.type !== "repos");
    const done = S.logs.some((x) => x.date === d && counts(x));
    const miss = d < t && planned.some((s) => !byPlan.has(s.id));
    const [dot, say] = miss ? ["miss", "à saisir"] : done ? ["done", "faite"]
      : planned.length && d >= t ? ["plan", "prévue"] : ["", "rien"];
    return `<a href="#/week" class="wd ${d === t ? "on" : ""}" aria-label="${U.fmtDay(d, true)}, ${say}"${d === t ? ' aria-current="date"' : ""}>
      <span>${l}</span><b>${+d.slice(8)}</b><i class="${dot}"></i></a>`;
  }).join("")}</nav>`;
}

// Trois chiffres au plus pour résumer une séance faite. Seulement ce qui a été mesuré.
export function highlights(S, l) {
  if (l.status === "saute") return [];
  const items = (l.blocks || []).flatMap((b) => b.items || []);
  const sets = (id) => items.filter((it) => !id || it.exercise === id).flatMap((it) => (it.sets || []).filter((x) => x.done !== false));
  const out = [];
  const st = items.filter((it) => it.station?.duration_s);
  if (st.length > 1) {
    const sum = st.reduce((a, it) => a + it.station.duration_s, 0);
    out.push([U.fmtDuration(sum), `${st.length} stations`]);
    const next = S.objectifs?.course;
    const est = st.map((it) => (it.station.comparable && it.station.format === next?.format ? next?.estim_stations_s?.[it.exercise] : null));
    if (est.every(Boolean)) out.push([fmtDelta(sum - est.reduce((a, x) => a + x, 0)), `sur l'estimé ${raceCity(next)}`, true]);
    const run = sets("course").filter((x) => x.speed_kmh && x.distance_m >= 800).at(-1);
    if (run) out.push([run.speed_kmh.toFixed(1).replace(".", ","), "km/h au dernier run"]);
  } else if (l.type === "course") {
    const runs = sets("course").map((x) => {
      const m = x.distance_m || (x.duration_s && x.speed_kmh ? (x.duration_s * x.speed_kmh) / 3.6 : 0);
      return [m, x.duration_s || (m && x.speed_kmh ? (m / x.speed_kmh) * 3.6 : 0)];
    });
    if (runs.length && runs.every(([m, s]) => m && s)) {
      const m = runs.reduce((a, r) => a + r[0], 0);
      out.push([fr(m / 1000), "km"], [U.fmtDuration(runs.reduce((a, r) => a + r[1], 0) / m * 1000), "par km"]);
    }
  } else if (l.type === "muscu" && sets().length) out.push([sets().length, "séries"]);
  if (l.duration_min) out.push([l.duration_min, "min"]);
  if (l.hr_avg) out.push([l.hr_avg, "FC moyenne"]);
  // Course : la FC dit plus que la durée quand la distance et l'allure sont déjà là.
  if (l.type === "course" && out.length > 3) out.splice(2, 1);
  return out.slice(0, 3);
}

function dayCard(S, { s, log }) {
  const { title, detail, moment } = splitTitle(s);
  if (log) {
    const kv = highlights(S, log);
    const compare = (log.blocks || []).some((b) => (b.items || []).some((it) => it.station));
    return `<section class="tday">
      <a class="tday-h" href="${logHref(log)}"><h2>${esc(title)}</h2>
        <span class="meta">${join([DONE[log.status], log.rpe != null && log.status !== "saute" ? `RPE ${fr(log.rpe)}` : ""])}</span></a>
      ${kv.length ? `<div class="kvs">${kv.map(([v, k, hot]) => `<div class="${hot ? "hot" : ""}"><b>${esc(v)}</b><span>${esc(k)}</span></div>`).join("")}</div>` : ""}
      <div class="two-btn">${compare ? `<a class="btn light" href="#/progress">Comparer à mes courses</a>` : ""}
        <a class="btn ghost" href="${logHref(log)}">Voir ma saisie</a></div>
    </section>`;
  }
  const rest = s.type === "repos";
  return `<section class="tday">
    <a class="tday-h" href="${sessionHref(s)}"><h2>${esc(title)}</h2><span class="meta">${join([minutes(s), rpeOf(s)])}</span></a>
    ${detail || moment || s.when ? `<p class="tday-d">${esc(cap(join([detail, s.when || moment])))}</p>` : ""}
    ${s.attention ? `<p class="care">${icon("alert", 18)}<span>${esc(s.attention)}</span></p>` : ""}
    ${rest ? "" : `<div class="two-btn"><a class="btn" href="#/edit/plan/${encodeURIComponent(s.id)}">Saisir la séance</a>
      <a class="btn ghost" href="${sessionHref(s)}">Voir le détail</a></div>`}
  </section>`;
}

const lineRow = (href, small, title, cls = "") => `<a class="lrow" href="${href}">
  <span><small class="${cls}">${esc(small)}</small><b>${esc(title)}</b></span>${icon("right", 20)}</a>`;

export function viewToday(S) {
  const t = today();
  const byPlan = byPlanId(S);
  const sessions = [...S.plan.sessions].sort((a, b) => a.date.localeCompare(b.date));
  const now = entriesOf(S, t, byPlan);
  const missing = sessions.filter((s) => s.date < t && U.daysBetween(s.date, t) <= 7 && !byPlan.has(s.id) && s.type !== "repos");
  const next = sessions.filter((s) => s.date > t).slice(0, 2);
  const msg = String(S.plan.message_coach || "").trim();
  const when = (s) => (s.date === U.addDays(t, 1) ? "Demain" : dayLabel(s.date));
  return `
    ${hero(S, t)}
    ${weekStrip(S, t, byPlan)}
    ${now.length ? now.map((e) => dayCard(S, e)).join("") : `<p class="empty">Rien de prévu aujourd'hui.</p>`}
    <div class="lrows">
      ${missing.map((s) => lineRow(`#/edit/plan/${encodeURIComponent(s.id)}`, `À saisir, ${dayLabel(s.date).toLowerCase()}`, splitTitle(s).title, "todo")).join("")}
      ${next.map((s) => { const x = splitTitle(s); return lineRow(sessionHref(s), join([when(s), x.moment, minutes(s), rpeOf(s)]), x.title); }).join("")}
      ${msg ? `<details class="lrow coachline"><summary><span><small>Coach</small><b>${esc(msg)}</b></span>${icon("down", 20)}</summary>
        <p>${esc(msg)}</p></details>` : ""}
    </div>
    ${!next.length ? `<p class="empty">Aucune séance planifiée ensuite. Demande au coach.</p>` : ""}
    <a class="btn ghost wide" href="#/edit/new">Saisir une séance libre</a>`;
}

// ---------------------------------------------------------------- Semaine

function weekBlock(S, monday, t, byPlan) {
  const days = Array.from({ length: 7 }, (_, i) => U.addDays(monday, i));
  const all = days.map((d) => [d, entriesOf(S, d, byPlan)]);
  const flat = all.flatMap(([, e]) => e);
  const done = flat.filter((e) => e.log && counts(e.log)).length;
  const todo = flat.filter((e) => !e.log && e.s.type !== "repos").length;
  const n = (x, w) => `${x} ${w}${x > 1 ? "s" : ""}`;
  const count = done ? n(done, "séance faite").replace("séance faites", "séances faites") : todo ? n(todo, "séance") : "";
  // Phase où tombe la plus grande partie de la semaine.
  const ph = phaseOn(S, U.addDays(monday, 3)) || phaseOn(S, monday);
  const row = (d, e, first) => {
    const label = `<span class="wr-d ${d === t ? "now" : ""}">${first ? dayLabel(d) : ""}</span>`;
    if (!e) return `<div class="wrow off">${label}<span>Rien</span><span></span></div>`;
    const { s, log } = e;
    const { title, moment } = splitTitle(s);
    const off = s.type === "repos" || log?.status === "saute";
    let right = "";
    if (log?.status === "saute") right = "Sautée";
    else if (log) right = `${log.rpe != null ? `RPE ${fr(log.rpe)}` : ""}${icon("check", 18, 2.6)}`;
    else if (s.type !== "repos") right = d < t ? `<span class="todo">À saisir</span>` : join([moment, minutes(s)]);
    return `<a class="wrow ${off ? "off" : ""}" href="${log ? logHref(log) : sessionHref(s)}">${label}<b>${esc(title)}</b><span class="wr-r">${right}</span></a>`;
  };
  return `<section class="wblock">
    <div class="wb-h"><h2>${esc(ph ? phaseName(ph) : `Semaine du ${dayMonth(monday)}`)}</h2><span class="meta">${count}</span></div>
    ${ph ? `<p class="meta wb-s">Du ${dayMonth(monday)} au ${dayMonth(days[6])}</p>` : ""}
    ${all.map(([d, es]) => (es.length ? es.map((e, i) => row(d, e, !i)).join("") : row(d, null, true))).join("")}
  </section>`;
}

export function viewWeek(S, start) {
  const t = today();
  const now = U.mondayOf(t);
  const monday = U.mondayOf(start || t);
  const byPlan = byPlanId(S);
  const second = U.addDays(monday, 7);
  const showNext = monday >= now && S.plan.sessions.some((s) => U.mondayOf(s.date) === second);
  return `
    <div class="page-h"><h1>Semaine</h1><div class="nav-btns">
      ${monday !== now ? `<a class="nav-now" href="#/week">Cette semaine</a>` : ""}
      <a class="nbtn flip" href="#/week/${U.addDays(monday, -7)}" aria-label="Semaine précédente">${icon("right", 22)}</a>
      <a class="nbtn" href="#/week/${second}" aria-label="Semaine suivante">${icon("right", 22)}</a></div></div>
    ${weekBlock(S, monday, t, byPlan)}
    ${showNext ? weekBlock(S, second, t, byPlan) : ""}
    <a class="btn line wide" href="#/history">Voir l'historique, ${S.logs.filter(counts).length} séances faites</a>`;
}

// ---------------------------------------------------------------- Saison

const seasonRow = (date, name, sub, right, href) => {
  const inner = `<span class="meta">${esc(date)}</span><span class="sr-n"><b>${esc(name)}</b><small>${esc(sub)}</small></span>${right}`;
  return href ? `<a class="sr" href="${href}">${inner}</a>` : `<div class="sr">${inner}</div>`;
};

// Phases entre la dernière course et la prochaine, remplies jusqu'à aujourd'hui.
function phaseBar(S, c, last, t) {
  const from = last ? U.addDays(last, 1) : t;
  const list = (S.objectifs.phases || []).filter((p) => p.fin >= from && p.debut <= c.date);
  if (!list.length) return "";
  const cur = list.find((p) => p.debut <= t && t <= p.fin);
  // Libellé court : « Bloc Toulouse — charge » → « Charge », « Récup post-Paris » → « Récup ».
  const short = (p) => { const n = phaseName(p); return cap(n.includes(", ") ? n.split(", ").at(-1) : n.split(" ")[0]); };
  return `<div class="pseg">${list.map((p) => {
    const len = U.daysBetween(p.debut, p.fin) + 1;
    const pct = Math.min(100, Math.max(0, ((U.daysBetween(p.debut, t) + 1) / len) * 100));
    return `<div style="flex-grow:${len}"><i><u style="width:${pct.toFixed(0)}%"></u></i><span>${esc(list.length > 1 ? short(p) : "")}</span></div>`;
  }).join("")}</div>
  ${cur ? `<p>${esc(phaseName(cur))}, ${phaseWeek(cur, t)}</p>` : ""}`;
}

function raceBand(S, c, last, t) {
  const j = countdown(c);
  const cibles = c.cibles || [];
  return `<section class="band"><div class="band-h"><h2>${esc(raceCity(c))}</h2><b>${j}</b></div>
    <p>${esc(cap(join([raceDay(c), join([FORMAT[c.format]?.toLowerCase(), c.partenaire && `avec ${c.partenaire}`], " ")])))}.${raceDoubt(c) ? ` ${cap(raceDoubt(c))}.` : ""}</p>
    ${cibles.length ? `<div class="band-c">${cibles.map((x) => `<div><span>${esc(x.label)}</span><b>${esc(x.valeur)}</b></div>`).join("")}</div>` : ""}
    ${phaseBar(S, c, last, t)}</section>`;
}

// « 3:50 (Paris 19/12, à deux) — … » → « 3:50 ». Rien si le texte ne commence pas par une mesure lisible.
const measure = (txt) => String(txt || "").match(/\d{1,2}:\d{2}(?::\d{2})?|\d+(?:,\d+)?(?:-\d+(?:,\d+)?)?\s*km\/h/)?.[0] || "";

const fold = (title, html) => `<details class="fold"><summary>${title}${icon("down", 20)}</summary><div>${html}</div></details>`;

export function viewSeason(S) {
  const o = S.objectifs;
  const p = S.profil;
  if (!o) return `<p class="empty">Objectifs non chargés.</p>`;
  const t = today();
  const c = o.course && o.course.date >= t ? o.course : null;
  const known = new Map(races(S).map((r) => [r.id, r]));
  const past = S.logs.filter((l) => l.type === "course_officielle" && l.status !== "saute" && l.date <= t && l.date >= U.addDays(t, -365))
    .sort((a, b) => a.date.localeCompare(b.date));
  const other = (o.cibles || []).filter((x) => !(c?.cibles || []).some((y) => y.label === x.label));
  const ref = o.references;
  const goals = o.objectifs_perso || [];
  return `
    <div class="page-h"><h1>Saison</h1></div>
    <div>${past.map((l) => {
      const r = known.get(l.id);
      return seasonRow(dayMonth(l.date), r?.name || raceName(l), r ? join([FORMAT[r.format], r.partner]) : "", `<strong>${esc(raceTime(l))}</strong>`, logHref(l));
    }).join("")}</div>
    ${c ? raceBand(S, c, past.at(-1)?.date, t) : `<p class="empty">Aucune course prévue. Le coach peut en ajouter une.</p>`}
    <div>${(o.upcoming || []).filter((x) => x !== c).map((x) =>
      seasonRow(x.date_supposee ? `~ ${dayMonth(x.date)}` : dayMonth(x.date), raceCity(x), join([FORMAT[x.format], x.partenaire]),
        `<span class="sr-s">${cap(RACE_STATUS[x.statut] || "")}</span>`)).join("")}</div>
    ${goals.length ? `<h2 class="in">Mes objectifs</h2>${goals.map((x) => {
      const [a, b] = [measure(x.actuel), measure(x.cible)];
      return `<details class="goal"><summary><span>${esc(x.label)}</span>${a && b ? `<b>${esc(a)} vers ${esc(b)}</b>` : ""}${icon("down", 18)}</summary>
        <p><span class="meta">Actuel</span> ${esc(x.actuel)}</p><p><span class="meta">Cible</span> ${esc(x.cible)}</p></details>`;
    }).join("")}` : ""}
    ${other.map((x) => `<p class="meta in">${esc(x.label)} : ${esc(x.valeur)}</p>`).join("")}
    <div class="folds">
    ${p?.blessures?.length ? fold("Blessures", p.blessures.map((b) => `<div class="box ${b.statut === "Récupéré" ? "" : "pain"}"><span>${esc(b.zone)}, ${esc(b.statut)}</span>${esc(b.note)}</div>`).join("")) : ""}
    ${ref ? fold("Détail des courses", `<div class="scroll-x"><table class="tbl">
      <tr><th></th>${ref.colonnes.map((x) => `<th>${esc(x)}</th>`).join("")}</tr>
      ${ref.segments.map((s) => `<tr><td>${esc(s.segment)}</td>${s.valeurs.map((v) => `<td>${esc(v)}</td>`).join("")}</tr>`).join("")}
    </table></div><p class="meta">${esc(ref.note || "")}</p>`) : ""}
    ${p ? fold("Allures et profil", `<div class="stats">
      <div><span>VMA</span><strong>${p.vma_kmh} km/h</strong></div><div><span>FC max</span><strong>${p.fc_max}</strong></div>
      <div><span>Z2 max</span><strong>${p.fc_z2_max} bpm</strong></div><div><span>Poids</span><strong>${p.poids_kg} kg</strong></div></div>
      <div class="scroll-x"><table class="tbl"><tr><th></th><th>Ph. 1</th><th>Ph. 4</th><th>Ph. 5</th></tr>
      ${p.allures.map((a) => `<tr><td>${esc(a.type)}<br><span class="meta">${esc(a.note)}</span></td><td>${a.phase1}</td><td>${a.phase4}</td><td>${a.phase5}</td></tr>`).join("")}
    </table></div>`) : ""}
    ${(o.phases || []).length ? fold("Toutes les phases", `<div class="phases">${o.phases.map((ph) => `<div class="phase ${ph.debut <= t && t <= ph.fin ? "on" : ph.fin < t ? "past" : ""}">
      <strong>${esc(ph.nom)}</strong><span class="meta">${U.fmtShort(ph.debut)} → ${U.fmtShort(ph.fin)} · ${esc(ph.focus)}</span></div>`).join("")}</div>`) : ""}
    </div>`;
}

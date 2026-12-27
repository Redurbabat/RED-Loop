/** Auswertung über alles: Kalender, Kosten und Zeit pro Projekt, Wochenziel, Kontingent für die nächsten Aufträge, Code-Stadt, Tabelle. */
import {ENGINES} from './engines.mjs';
import {KINDS, STEPS} from './roles.mjs';
import * as repo from './git.mjs';

const DAY = 86_400_000, pad = n => String(n).padStart(2, '0'), nameOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const monday = d => new Date(d.getFullYear(), d.getMonth(), d.getDate() - (d.getDay() + 6) % 7);
/** Excel und Numbers führen Zellen aus, die mit = + - @ beginnen. Ein Apostroph macht daraus Text. */
const cell = v => { let x = v === null || v === undefined ? '' : String(v); if (typeof v === 'string' && /^[=+\-@\t\r]/.test(x)) x = `'${x}`; return /[";\n\r]/.test(x) ? `"${x.replaceAll('"', '""')}"` : x; };
export const table = rows => `\uFEFF${rows.map(r => r.map(cell).join(';')).join('\r\n')}\r\n`;
const SKIP = /(?:^|\/)(?:node_modules|vendor|Pods|dist|build|\.git|\.next|coverage)\/|(?:^|\/)(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Podfile\.lock|Cargo\.lock)$|\.(?:png|jpe?g|gif|webp|ico|icns|pdf|zip|mp[34]|mov|woff2?|ttf|otf|jar|wasm|psd|min\.js|map)$/i;

export const insight = {
  /** Was an welchem Tag fertig wurde, fällig ist oder startet. */
  calendar(month) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month ?? '')) throw new Error('Unbekannter Monat'); const [y, m] = month.split('-').map(Number), from = new Date(y, m - 1, 1), to = new Date(y, m, 1), days = {}, now = this.now(), put = (day, x) => { if (day.startsWith(month)) (days[day] ??= []).push(x); };
    for (const t of this.state.tasks) {
      const x = {id: t.id, title: t.title, project: t.project, status: t.status}, over = ['fertig', 'ausgelassen'].includes(t.status);
      if (t.status === 'fertig' && t.updated >= from && t.updated < to) put(nameOf(new Date(t.updated)), {...x, what: 'fertig'}); if (t.due && !over && !t.archived) put(t.due, {...x, what: 'termin'}); if (t.day && t.status === 'wartet') put(t.day, {...x, what: 'start'});
    }
    for (const s of this.schedules) for (let d = new Date(Math.max(from, new Date(now.getFullYear(), now.getMonth(), now.getDate()))); d < to; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) if (s.days.includes(d.getDay()) && !(nameOf(d) === nameOf(now) && s.last === nameOf(now))) put(nameOf(d), {title: s.text.split('\n')[0].slice(0, 90), project: s.project, what: 'plan', time: s.time});
    const rank = {termin: 0, start: 1, plan: 2, fertig: 3}; for (const list of Object.values(days)) list.sort((a, b) => rank[a.what] - rank[b.what] || (a.time ?? '').localeCompare(b.time ?? '')); return {month, days};
  },
  insightSetup() { const c = this.config.insight ??= {}; c.prices ??= {}; c.minutes ??= 45; c.goal ??= 0; return c; },
  async saveInsight({prices, minutes, goal}) {
    const c = this.insightSetup(), number = (v, most) => { const n = Number(v); if (!Number.isFinite(n) || n < 0 || n > most) throw new Error('Bitte eine Zahl ab 0 eingeben'); return n; };
    const next = {...c}; if (prices) next.prices = Object.fromEntries(Object.keys(ENGINES).filter(id => prices[id] !== undefined).map(id => [id, number(prices[id], 10_000)])); if (minutes !== undefined) next.minutes = number(minutes, 1000); if (goal !== undefined) next.goal = Math.round(number(goal, 500));
    Object.assign(c, next); await this.store.saveConfig();
  },
  insight(days = 30) {
    const c = this.insightSetup(), now = this.now(), since = now.getTime() - days * DAY, {steps, ends} = this.store.stats, work = steps.filter(x => x.at >= since && x.engine), tests = steps.filter(x => x.at >= since && x.step === 'test' && ['ok', 'rot'].includes(x.result)), done = ends.filter(x => x.at >= since), sum = (list, f) => list.reduce((n, x) => n + (f(x) || 0), 0), label = id => ENGINES[id]?.label;
    const priced = Object.entries(c.prices).filter(([id, p]) => ENGINES[id] && p > 0).map(([id, p]) => ({id, all: sum(work.filter(x => x.engine === label(id)), x => x.ms), cost: p * days / 30.4}));
    const projects = this.state.projects.map(p => {
      const e = done.filter(x => x.project === p.id), w = work.filter(x => x.project === p.id), t = tests.filter(x => x.project === p.id), ok = e.filter(x => x.ok).length, shares = e.filter(x => typeof x.share === 'number');
      return {id: p.id, name: p.name, ok, bad: e.length - ok, hours: sum(w, x => x.ms) / 3_600_000, average: e.length ? sum(e, x => x.ms) / e.length : null, tests: t.length ? t.filter(x => x.result === 'ok').length / t.length : null, share: shares.length ? sum(shares, x => x.share) : null, cost: priced.length ? sum(priced, x => x.all ? x.cost * sum(w.filter(y => y.engine === label(x.id)), y => y.ms) / x.all : 0) : null, saved: ok * c.minutes / 60};
    }).filter(p => p.ok + p.bad + p.hours > 0).sort((a, b) => b.ok - a.ok || b.hours - a.hours);
    const start = monday(now), count = i => { const a = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 7 * i), b = new Date(a.getFullYear(), a.getMonth(), a.getDate() + 7); return ends.filter(x => x.ok && x.at >= a && x.at < b).length; }, weeks = Array.from({length: 8}, (_, i) => count(7 - i)); let streak = 0; if (c.goal) for (let i = weeks[7] >= c.goal ? 7 : 6; i >= 0 && weeks[i] >= c.goal; i--) streak++;
    // Nur aus echten Aufträgen dieser KI, mindestens drei. Sonst wäre es geraten.
    const left = Object.entries(this.engines).map(([id, e]) => { const u = e.usage, mine = ends.filter(x => x.engine === id && x.share > 0).slice(-20); if (typeof u?.utilization !== 'number' || (u.resetsAt && u.resetsAt < now) || mine.length < 3) return null; return {id, label: label(id), n: Math.floor(Math.max(0, 1 - u.utilization) / (sum(mine, x => x.share) / mine.length)), from: mine.length, resetsAt: u.resetsAt ?? null}; }).filter(Boolean);
    return {days, projects, minutes: c.minutes, prices: c.prices, goal: c.goal, weeks, streak, left, open: this.state.tasks.filter(t => t.status === 'wartet' && !t.archived).length};
  },
  /** Häuser aus Dateien: Grundfläche nach Ordner, Höhe nach Grösse. `at` zählt über die ausgewählten Stände, 0 ist der älteste. */
  async city(id, at) {
    const {path: root} = this.project(id), raw = (await repo.git(root, ['log', '--first-parent', '--format=%H%x09%ct%x09%s', '-n', '2000'])).trim().split('\n').filter(Boolean); if (!raw.length) return {stops: [], at: 0, files: [], more: 0};
    const step = Math.max(1, Math.ceil(raw.length / 24)), stops = raw.filter((_, i) => i % step === 0 || i === raw.length - 1).reverse().map(l => { const [commit, time, title] = l.split('\t'); return {commit, at: Number(time) * 1000, title: title.slice(0, 100)}; }), here = Number.isInteger(at) ? Math.max(0, Math.min(stops.length - 1, at)) : stops.length - 1;
    const files = (await repo.git(root, ['ls-tree', '-r', '-l', '-z', stops[here].commit])).split('\0').filter(Boolean).map(l => { const m = l.match(/^\d+ blob [0-9a-f]+\s+(\d+)\t(.+)$/s); return m && !SKIP.test(m[2]) ? {file: m[2], size: Number(m[1])} : null; }).filter(f => f?.size).sort((a, b) => b.size - a.size);
    return {stops: stops.map(({commit, ...s}) => ({...s, commit: commit.slice(0, 7)})), at: here, files: files.slice(0, 260), more: Math.max(0, files.length - 260), total: files.length, size: files.reduce((n, f) => n + f.size, 0)};
  },
  tableOf(what) {
    const project = id => this.state.projects.find(p => p.id === id)?.name ?? 'Entferntes Projekt', when = t => { const d = new Date(t); return `${nameOf(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; }, comma = n => String(Math.round(n * 100) / 100).replace('.', ',');
    if (what === 'schritte') return table([['Zeit', 'Projekt', 'Schritt', 'KI', 'Minuten', 'Ergebnis'], ...this.store.stats.steps.map(x => [when(x.at), project(x.project), STEPS[x.step]?.label ?? x.step, x.engine ?? '', comma(x.ms / 60_000), x.result])]);
    return table([['Auftrag', 'Projekt', 'Art', 'Stand', 'Angelegt', 'Geändert', 'Arbeitszeit in Minuten', 'Tests', 'Etiketten', 'Termin'], ...this.state.tasks.map(t => [t.title, project(t.project), KINDS[t.kind].label, t.status, when(t.created), when(t.updated), comma((t.history ?? []).reduce((n, x) => n + x.ms, 0) / 60_000), t.tested === true ? 'bestanden' : t.tested === false ? 'rot' : '', (t.labels ?? []).join(', '), t.due ?? ''])]);
  },
};

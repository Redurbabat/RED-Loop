import {run} from './exec.mjs';

/** Prüft neue Pakete, bevor sie installiert werden. Abgefragt wird nur der Name beim öffentlichen Verzeichnis, genau wie beim Installieren. */
const POPULAR = ['react', 'react-dom', 'lodash', 'express', 'axios', 'chalk', 'commander', 'typescript', 'webpack', 'vite', 'next', 'vue', 'svelte', 'eslint', 'prettier', 'jest', 'vitest', 'playwright', 'dotenv', 'cross-env', 'moment', 'dayjs', 'date-fns', 'uuid', 'zod', 'tailwindcss', 'postcss', 'rollup', 'esbuild', 'puppeteer', 'electron', 'three', 'requests', 'numpy', 'pandas', 'flask', 'django', 'fastapi', 'pillow', 'pytest', 'pydantic', 'beautifulsoup4', 'matplotlib', 'scipy', 'colorama', 'urllib3'];
const DAY = 86_400_000, KEYS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];
export function near(a, b) { if (a === b || Math.abs(a.length - b.length) > 1 || a.length < 4) return false; let i = 0; while (i < a.length && a[i] === b[i]) i++; const [x, y] = [a.slice(i), b.slice(i)]; return x.slice(1) === y || x === y.slice(1) || x.slice(1) === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2)); }
const parse = text => { try { return JSON.parse(text); } catch { return null; } };
const npmOf = text => { const j = parse(text), out = new Map(); for (const k of KEYS) for (const [n, v] of Object.entries(j?.[k] ?? {})) if (typeof v === 'string') out.set(n, v); return out; };
const pipOf = text => new Map(text.split('\n').map(l => l.replace(/#.*/, '').trim()).filter(l => l && !l.startsWith('-')).map(l => l.match(/^([A-Za-z0-9._-]+)(?:\[[^\]]*\])?\s*(.*)$/)).filter(Boolean).map(m => [m[1].toLowerCase(), m[2]]));
/** Liest aus Git, welche Pakete seit `base` neu sind. Auch neue Scripts, die npm beim Installieren von selbst startet. */
export async function newPackages(folder, base) {
  const show = async (at, file) => { const r = await run('git', ['show', `${at}:${file}`], {cwd: folder}); return r.code === 0 ? r.out : ''; }, changed = (await run('git', ['diff', '--name-only', '-z', '--diff-filter=AM', `${base}..HEAD`], {cwd: folder})).out.split('\0').filter(f => /(^|\/)(package\.json|requirements[\w.-]*\.txt)$/.test(f) && !/node_modules\//.test(f)), list = [];
  for (const file of changed.slice(0, 20)) { const npm = file.endsWith('.json'), read = npm ? npmOf : pipOf, [before, now] = [await show(base, file), await show('HEAD', file)], old = read(before); for (const [name, wanted] of read(now)) if (!old.has(name) || (npm && old.get(name) !== wanted && !/^[\^~]?\d/.test(wanted) && wanted !== '*')) list.push({kind: npm ? 'npm' : 'pip', name, wanted, file});
    if (npm) { const a = parse(before)?.scripts ?? {}, b = parse(now)?.scripts ?? {}; for (const k of ['preinstall', 'install', 'postinstall', 'prepare']) if (b[k] && b[k] !== a[k]) list.push({kind: 'script', name: k, wanted: String(b[k]).slice(0, 200), file}); } }
  return [...new Map(list.map(x => [`${x.kind}:${x.name}:${x.wanted}`, x])).values()].slice(0, 40);
}
/** Gibt Gründe zurück, die gegen ein Paket sprechen. Leer heisst: nichts Auffälliges gefunden, nicht: sicher. */
export async function judgePackage({kind, name, wanted}, {get = fetch, now = Date.now()} = {}) {
  if (kind === 'script') return [`startet beim Installieren von selbst: ${wanted}`]; const bad = [];
  if (/^(git|https?|file|link|github):|^[\w.-]+\/[\w.-]+(#|$)|^\s*@/.test(wanted)) bad.push(`kommt nicht aus dem öffentlichen Verzeichnis (${wanted.slice(0, 80)})`);
  const twin = POPULAR.find(p => near(name, p)); if (twin) bad.push(`heisst fast wie das bekannte Paket «${twin}»`);
  if (!/^(npm:)?(@[a-z0-9~-][\w.~-]*\/)?[a-z0-9~-][\w.~-]*$/i.test(name)) return [...bad, 'hat einen ungültigen Namen']; if (/^(file|link):/.test(wanted)) return bad;
  const ask = async url => { const r = await get(url, {signal: AbortSignal.timeout(15_000), headers: {accept: 'application/json'}}); if (r.status === 404) return null; if (!r.ok) throw new Error(String(r.status)); return r.json(); };
  try {
    if (kind === 'npm') {
      const [info, use] = await Promise.all([ask(`https://registry.npmjs.org/${name.replace('/', '%2f')}`), ask(`https://api.npmjs.org/downloads/point/last-week/${name}`).catch(() => null)]); if (!info) return [...bad, 'gibt es nicht. Die KI hat den Namen vermutlich erfunden'];
      const made = Date.parse(info.time?.created), last = info.versions?.[info['dist-tags']?.latest]; if (now - made < 30 * DAY) bad.push(`gibt es erst seit ${Math.max(1, Math.round((now - made) / DAY))} Tagen`);
      if (typeof use?.downloads === 'number' && use.downloads < 500) bad.push(`wird kaum benutzt (${use.downloads} Mal pro Woche geladen)`); if (last?.deprecated) bad.push('ist veraltet'); if (['preinstall', 'install', 'postinstall'].some(k => last?.scripts?.[k])) bad.push('führt beim Installieren eigene Befehle aus');
    } else { const info = await ask(`https://pypi.org/pypi/${name}/json`); if (!info) return [...bad, 'gibt es nicht. Die KI hat den Namen vermutlich erfunden']; const times = Object.values(info.releases ?? {}).flat().map(f => Date.parse(f.upload_time_iso_8601)).filter(Boolean), made = Math.min(...times); if (times.length && now - made < 30 * DAY) bad.push(`gibt es erst seit ${Math.max(1, Math.round((now - made) / DAY))} Tagen`); if (info.info?.yanked) bad.push('wurde zurückgezogen'); }
  } catch { bad.push('liess sich nicht prüfen, das Verzeichnis antwortet nicht'); }
  return bad;
}

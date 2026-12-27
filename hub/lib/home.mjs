/** Verbindung zum RED Home Server (Redion). Notizen liest nur notes.mjs, und nur, wenn es erlaubt ist. */
const problem = {401: 'Die Verbindung ist abgelaufen. Bitte neu verbinden', 404: 'Unter dieser Adresse läuft kein RED Home Server', 429: 'Zu viele Codes. Bitte in ein paar Minuten nochmals'};
async function call(url, route, {method = 'GET', token, body} = {}) {
  const response = await fetch(new URL(route, url), {method, redirect: 'error', signal: AbortSignal.timeout(20_000), headers: {...(token ? {authorization: `Bearer ${token}`} : {}), ...(body ? {'content-type': 'application/json'} : {})}, body: body && JSON.stringify(body)}).catch(() => { throw new Error('Der RED Home Server ist nicht erreichbar'); });
  const data = await response.json().catch(() => ({})); if (!response.ok) throw Object.assign(new Error(problem[response.status] ?? `Der Server antwortet mit ${response.status}`), {status: response.status}); return {status: response.status, data};
}
export function homeUrl(text) {
  const url = URL.canParse(text) ? new URL(text) : null; if (!url || !(url.protocol === 'https:' || (url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname))) || url.username) throw new Error('Bitte die Adresse mit https eingeben, zum Beispiel https://redhome.tailnet.ts.net');
  return url.origin;
}
export const askCode = async url => { const {data} = await call(url, '/konto/code', {method: 'POST', body: {geraet: 'RED Loop'}}); if (!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(data.code ?? '')) throw new Error(problem[404]); return data.code; };
/** null, solange der Code auf dem Server noch nicht freigegeben ist. */
export const takeCode = async (url, code) => { const {status, data} = await call(url, '/konto/code-holen', {method: 'POST', body: {code}}); return status === 202 ? null : /^sit_\w+$/.test(data.token ?? '') ? data.token : null; };
export const ask = async (home, route, body) => (await call(home.url, route, {method: 'POST', token: home.token, body})).data;
const number = v => Number.isFinite(v) ? v : null;
export async function homeStatus({url, token}) {
  const {data: d} = await call(url, '/home/dashboard', {token}), share = (a, b) => number(a) !== null && b > 0 ? Math.round(100 * a / b) : null;
  return {cpu: number(d.cpu?.percent) === null ? null : Math.round(d.cpu.percent), ram: share(d.memory?.usedBytes, d.memory?.totalBytes), disk: share(d.storage?.totalBytes - d.storage?.availableBytes, d.storage?.totalBytes), free: number(d.storage?.availableBytes), temperature: number(d.temperatureC), uptime: number(d.uptimeSeconds), devices: number(d.devices?.authorizedSessions), storage: ['ok', 'warning', 'critical'].includes(d.storageReview?.status) ? d.storageReview.status : null, services: Object.fromEntries(Object.entries(d.services ?? {}).slice(0, 12).map(([k, v]) => [String(k).slice(0, 30), String(v).slice(0, 30)]))};
}

/** Apps und Geräte. Beides sind nur Namen und Zahlen, nie Inhalte. Ältere Server kennen es noch nicht, dann bleibt es leer. */
export async function homeMore({url, token}) {
  const get = route => call(url, route, {token}).then(x => x.data, () => ({})), [a, g] = await Promise.all([get('/home/apps'), get('/konto/geraete')]), text = (v, n = 60) => String(v ?? '').slice(0, n);
  return {apps: (Array.isArray(a.apps) ? a.apps : []).slice(0, 40).map(x => ({id: text(x.app), name: text(x.name ?? x.label ?? x.app), connected: x.connected === true, sessions: number(x.sessions) ?? 0, objects: number(x.storage?.objects) ?? 0, bytes: number(x.storage?.encodedBytes) ?? 0})), devices: (Array.isArray(g.geraete) ? g.geraete : []).slice(0, 40).map(x => ({name: text(x.geraet), since: text(x.angelegt, 30), own: x.aktuell === true}))};
}

/** Sicherung auf Red Home: ein Platz pro Wochentag, vor dem Senden verschlüsselt. Der Server sieht nur Zeichensalat. */
const PIECE = 1024 * 1024, spot = day => `red-loop-sicherung-${day}`;
export async function area(home) { const {data} = await call(home.url, '/konto/ich', {token: home.token}); const id = data.bereiche?.[0]?.id; if (typeof id !== 'string') throw new Error('Auf Red Home gibt es noch keinen Bereich. Bitte Redion dort einmal öffnen'); return id; }
export async function saveToHome(home, data, day = new Date().getDay()) {
  const bereich = await area(home), dateiId = spot(day), teile = Math.ceil(data.length / PIECE), post = (route, body) => call(home.url, route, {method: 'POST', token: home.token, body: {bereich, ...body}});
  await post('/datei/melden', {datei: {id: dateiId, name: `RED Loop Sicherung ${day}`, groesse: data.length, typ: 'application/octet-stream', seite: dateiId, teile, verschluesselt: true}});
  for (let nr = 0; nr < teile; nr++) await post('/datei/stueck', {dateiId, nr, base64: data.subarray(nr * PIECE, (nr + 1) * PIECE).toString('base64')});
}
export async function listOnHome(home) {
  const bereich = await area(home), found = []; let seit = '';
  for (let i = 0; i < 50; i++) { const {data} = await call(home.url, '/datei/stand', {method: 'POST', token: home.token, body: {bereich, seit, grenze: 200}}); for (const d of data.dateien ?? []) if (/^red-loop-sicherung-\d$/.test(d.id) && !d.geloescht) found.push({day: Number(d.id.at(-1)), size: Number(d.groesse), parts: Number(d.teile), at: Date.parse(d.geaendert) || null}); if (!data.mehr || !data.marke || data.marke === seit) break; seit = data.marke; }
  return [...new Map(found.map(f => [f.day, f])).values()].sort((a, b) => b.at - a.at);
}
export async function readFromHome(home, day) {
  const item = (await listOnHome(home)).find(x => x.day === day); if (!item || item.parts > 200) throw new Error('Diese Sicherung gibt es auf Red Home nicht');
  const bereich = await area(home), parts = []; for (let nr = 0; nr < item.parts; nr++) { const {data} = await call(home.url, '/datei/runter', {method: 'POST', token: home.token, body: {bereich, dateiId: spot(day), nr}}); parts.push(Buffer.from(String(data.base64 ?? ''), 'base64')); }
  return Buffer.concat(parts);
}

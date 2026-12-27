import {createCipheriv, createDecipheriv, randomBytes} from 'node:crypto';
import {run} from './exec.mjs';
import {accountRing, isWin} from './windows.mjs';

const SERVICE = 'RED Loop', ACCOUNT = 'red-loop';
export const seal = (key, data) => { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv); return Buffer.concat([iv, c.update(data), c.final(), c.getAuthTag()]); };
export const open = (key, box) => { const d = createDecipheriv('aes-256-gcm', key, box.subarray(0, 12)); d.setAuthTag(box.subarray(-16)); return Buffer.concat([d.update(box.subarray(12, -16)), d.final()]); };

/** Im Schlüsselbund liegt genau ein Schlüssel. Damit sind alle anderen in config.json verschlüsselt. Er geht über die Eingabe hinein, nie als Argument. */
export const keychain = {
  async read() { const r = await run('/usr/bin/security', ['find-generic-password', '-a', ACCOUNT, '-s', SERVICE, '-w'], {timeout: 60_000}); const text = r.out.trim(); return r.code === 0 && /^[0-9a-f]{64}$/.test(text) ? Buffer.from(text, 'hex') : null; },
  async write(key) { const r = await run('/usr/bin/security', ['-i'], {timeout: 60_000, input: `add-generic-password -U -a ${ACCOUNT} -s "${SERVICE}" -w ${key.toString('hex')}\n`}); if (r.code !== 0) throw new Error('Der Schlüsselbund nimmt den Schlüssel nicht an'); },
};
export const keychainFor = home => isWin ? accountRing(home, run) : keychain;
const SPOTS = [c => [c, 'token'], c => [c.telegram, 'botToken'], c => [c.mcp, 'token'], c => [c.homeServer, 'token'], c => [c.push, 'privateKey'], c => [c, 'backupKey'], c => [c, 'shortcutKey'], c => [c.partner, 'key'], c => [c.partner, 'accept'], c => [c.apple, 'key'], c => [c.apple, 'pushKey'], c => [c.house, 'token']];
/** Für die Datei: alle geheimen Felder leer, dafür ein verschlüsseltes Paket. */
export function sealConfig(config, key) {
  const copy = structuredClone(config), secret = {spots: SPOTS.map(f => { const [o, k] = f(copy); const v = o?.[k] ?? null; if (o && v) o[k] = ''; return v; }), apps: Object.fromEntries((copy.apps ?? []).map(a => { const s = {token: a.token, env: a.env}; delete a.token; delete a.env; return [a.id, s]; }))};
  copy.vault = seal(key, Buffer.from(JSON.stringify(secret))).toString('base64'); return copy;
}
export function openConfig(saved, key) {
  if (!saved.vault) return saved; const {vault, ...config} = saved; let secret;
  try { secret = JSON.parse(open(key, Buffer.from(vault, 'base64')).toString()); } catch { throw new Error('Der Schlüssel aus dem Schlüsselbund passt nicht zu config.json'); }
  SPOTS.forEach((f, i) => { const [o, k] = f(config); if (o && secret.spots[i]) o[k] = secret.spots[i]; });
  for (const a of config.apps ?? []) for (const [k, v] of Object.entries(secret.apps[a.id] ?? {})) if (v !== undefined) a[k] = v;
  return config;
}

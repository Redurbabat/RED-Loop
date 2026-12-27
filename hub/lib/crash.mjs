import {readFile, readdir, stat} from 'node:fs/promises';
import {homedir} from 'node:os';
import path from 'node:path';

const cut = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
/** Liest Absturzberichte von Apple: .ips (zwei JSON-Teile) und das ältere .crash. Namen und Geräte-Kennungen bleiben draussen. */
export function parseCrash(text) {
  const nl = text.indexOf('\n');
  try {
    const head = JSON.parse(text.slice(0, nl)), body = JSON.parse(text.slice(nl + 1)), images = body.usedImages ?? [], thread = body.threads?.[body.faultingThread ?? 0] ?? body.threads?.find(t => t.triggered);
    const frames = (body.lastExceptionBacktrace ?? thread?.frames ?? []).slice(0, 25).map(f => ({image: cut(images[f.imageIndex]?.name, 80), symbol: cut(f.symbol, 200), file: cut(f.sourceFile, 120), line: f.sourceLine ?? null}));
    return {app: cut(head.app_name ?? body.procName, 80), bundle: cut(head.bundleID ?? body.bundleInfo?.CFBundleIdentifier, 120), version: cut(head.app_version ?? '', 40), system: cut(head.os_version ?? '', 80), at: Date.parse(String(head.timestamp ?? body.captureTime ?? '').replace(' ', 'T').replace(/\.\d+ /, ' ').replace(/ ([+-]\d\d)(\d\d)$/, '$1:$2')) || null,
      reason: cut([body.exception?.type, body.exception?.signal, body.termination?.indicator, ...Object.values(body.asi ?? {}).flat()].filter(Boolean).join(', '), 600), frames};
  } catch { /* älteres Format */ }
  const field = name => text.match(new RegExp(`^${name}:\\s*(.+)$`, 'm'))?.[1]?.trim() ?? '', trace = text.match(/^(?:Last Exception Backtrace|Thread \d+ Crashed).*\n([\s\S]*?)\n\s*\n/m)?.[1];
  if (!field('Process') && !trace) return null;
  return {app: cut(field('Process').replace(/\s*\[\d+\]$/, ''), 80), bundle: cut(field('Identifier'), 120), version: cut(field('Version'), 40), system: cut(field('OS Version'), 80), at: null, reason: cut([field('Exception Type'), field('Termination Reason'), field('Application Specific Information')].filter(Boolean).join(', '), 600),
    frames: (trace ?? '').split('\n').slice(0, 25).map(l => { const m = l.match(/^\d+\s+(\S+)\s+0x\w+\s+(.+)$/); return m ? {image: m[1], symbol: cut(m[2], 200), file: '', line: null} : null; }).filter(Boolean)};
}
export const crashTask = c => `Behebe diesen Absturz. Suche zuerst die Ursache im Code. Ergänze einen Test, wenn es möglich ist.\n\nApp: ${c.app} ${c.version}\nSystem: ${c.system}\nGrund: ${c.reason || 'unbekannt'}\n\nAblauf vor dem Absturz (oberste Zeile zuletzt):\n${c.frames.map(f => `- ${f.image} ${f.symbol}${f.file ? ` (${f.file}${f.line ? `:${f.line}` : ''})` : ''}`).join('\n') || '- keine Angaben'}`;
/** Abstürze der Nutzer, die Xcode selbst von Apple holt (Organizer, App Store und TestFlight). */
export async function findXcodeCrashes(project, folder = path.join(homedir(), 'Library/Developer/Xcode/Products')) {
  const plain = s => s.toLowerCase().replace(/[^a-z0-9]/g, ''), names = [project.iosScheme, project.name].filter(Boolean).map(plain), found = [];
  for (const app of await readdir(folder).catch(() => [])) { if (!names.some(n => plain(app).endsWith(n))) continue;
    for (const e of await readdir(path.join(folder, app, 'Crashes'), {recursive: true, withFileTypes: true}).catch(() => [])) { if (found.length >= 200) break; if (!e.isFile() || !/\.(ips|crash)$/.test(e.name)) continue; const file = path.join(e.parentPath, e.name), info = await stat(file); if (info.size > 5_000_000) continue; const crash = parseCrash(await readFile(file, 'utf8')); if (crash?.frames.length) found.push({...crash, at: crash.at ?? info.mtimeMs}); } }
  return found;
}
/** Sucht Berichte der letzten 30 Tage, die zur App des Projekts gehören. */
export async function findCrashes(project, folder = path.join(homedir(), 'Library/Logs/DiagnosticReports')) {
  const plain = s => s.toLowerCase().replace(/[^a-z0-9]/g, ''), names = [project.iosScheme, project.name].filter(Boolean).map(plain), found = [];
  for (const e of await readdir(folder, {recursive: true, withFileTypes: true}).catch(() => [])) {
    if (!e.isFile() || !/\.(ips|crash)$/.test(e.name) || !names.some(n => plain(e.name).startsWith(n))) continue;
    const file = path.join(e.parentPath, e.name), info = await stat(file); if (Date.now() - info.mtimeMs > 30 * 86_400_000 || info.size > 5_000_000) continue;
    const crash = parseCrash(await readFile(file, 'utf8')); if (crash && crash.frames.length) found.push({...crash, at: crash.at ?? info.mtimeMs});
  }
  return found.sort((a, b) => b.at - a.at).slice(0, 20);
}

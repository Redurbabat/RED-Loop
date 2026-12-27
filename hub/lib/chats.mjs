/** Findet die Chats von Claude Code und Codex auf diesem Rechner. Liest nur, ändert nichts. */
import {existsSync} from 'node:fs';
import {open, readFile, readdir, stat} from 'node:fs/promises';
import {homedir} from 'node:os';
import path from 'node:path';
import {run} from './exec.mjs';

const PART = 256_000, line1 = text => { const t = String(text ?? '').replace(/\s+/g, ' ').trim(); return t.length > 120 ? `${t.slice(0, 119).replace(/\s+\S*$/, '')}…` : t; }, ID = /^[\w-]{8,80}$/;
/** Windows schreibt lange Pfade manchmal mit \\?\ davor. */
const plainPath = p => String(p ?? '').replace(/^\\\\\?\\/, '');
/** Anfang oder Ende einer Datei. Manche Chats sind mehrere hundert Megabyte gross. */
async function rows(file, end = false) {
  const handle = await open(file, 'r'); try {
    const {size} = await handle.stat(), n = Math.min(size, PART), data = Buffer.alloc(n); await handle.read(data, 0, n, end ? size - n : 0);
    return data.toString('utf8').split('\n').flatMap(l => { try { const j = JSON.parse(l); return j && typeof j === 'object' ? [j] : []; } catch { return []; } });
  } finally { await handle.close(); }
}
const said = content => typeof content === 'string' ? content : Array.isArray(content) ? content.filter(c => ['text', 'input_text'].includes(c?.type)).map(c => c.text).join(' ') : '';
/** Texte, die das Programm selbst einfügt, beginnen mit einem Zeichen wie < oder einer Überschrift. */
const human = text => text.trim() && !/^\s*(<|#|Caveat:|\[Request interrupted)/.test(text) ? text : '';

const seen = new Map();
async function claudeFile(file, id) {
  const info = await stat(file), mark = `${info.mtimeMs}:${info.size}`, old = seen.get(file); if (old?.mark === mark) return old.chat;
  const head = await rows(file), tail = info.size > PART ? await rows(file, true) : head, last = (type, key) => tail.findLast(j => j.type === type && j[key])?.[key] ?? head.findLast(j => j.type === type && j[key])?.[key];
  const first = head.filter(j => j.type === 'user' && !j.isMeta && !j.isSidechain).map(j => human(said(j.message?.content))).find(Boolean);
  // Mit «-p» gestartete Läufe gehören Programmen wie RED Loop selbst, nicht dem Besitzer.
  const auto = /^sdk/.test(head.find(j => j.entrypoint)?.entrypoint ?? ''), title = line1(last('custom-title', 'customTitle') ?? last('ai-title', 'aiTitle') ?? last('agent-name', 'agentName') ?? first), folders = [...new Set([head.find(j => j.cwd)?.cwd, tail.findLast(j => j.cwd)?.cwd].filter(Boolean).map(plainPath))];
  const chat = auto || !title || !folders.length ? null : {id, title, folders, at: info.mtimeMs}; seen.set(file, {mark, chat}); return chat;
}
/** `home` ist der Ordner eines Kontos, zum Beispiel ~/.claude. */
export async function claudeChats(home) {
  const base = path.join(home, 'projects'), out = [];
  for (const folder of await readdir(base).catch(() => [])) for (const name of await readdir(path.join(base, folder)).catch(() => [])) if (name.endsWith('.jsonl') && ID.test(name.slice(0, -6))) { const c = await claudeFile(path.join(base, folder, name), name.slice(0, -6)).catch(() => null); if (c) out.push(c); }
  return out;
}
/** Codex führt ein Verzeichnis als Datenbank. Kann dieses Node sie nicht lesen, helfen die Dateien. */
export async function codexChats(home) {
  const db = (await readdir(home).catch(() => [])).filter(n => /^state_\d+\.sqlite$/.test(n)).sort((a, b) => parseInt(b.slice(6)) - parseInt(a.slice(6)))[0];
  if (db) try {
    const {DatabaseSync} = await import('node:sqlite'), base = new DatabaseSync(path.join(home, db), {readOnly: true});
    try {
      return base.prepare('select * from threads').all().filter(r => !r.archived && ['vscode', 'cli'].includes(r.source) && r.thread_source !== 'subagent' && ID.test(r.id)).map(r => { const file = plainPath(r.rollout_path); return {id: r.id, title: line1(r.name || r.title || r.preview || r.first_user_message), folders: [plainPath(r.cwd)], at: Number(r.updated_at_ms) || Number(r.updated_at) * 1000 || 0, there: existsSync(file) || existsSync(`${file}.zst`)}; }).filter(c => c.there && c.title).map(({there, ...c}) => c);
    } finally { base.close(); }
  } catch { /* weiter mit den Dateien */ }
  const names = new Map((await readFile(path.join(home, 'session_index.jsonl'), 'utf8').catch(() => '')).split('\n').flatMap(l => { try { const j = JSON.parse(l); return [[j.id, j.thread_name]]; } catch { return []; } })), out = [];
  for (const name of await readdir(path.join(home, 'sessions'), {recursive: true}).catch(() => [])) if (name.endsWith('.jsonl')) try {
    const file = path.join(home, 'sessions', name), head = await rows(file), meta = head[0]?.payload; if (!meta?.id || !ID.test(meta.id) || !['vscode', 'cli'].includes(meta.source)) continue;
    const title = line1(names.get(meta.id) ?? head.filter(j => j.payload?.role === 'user').map(j => human(said(j.payload.content))).find(Boolean)); if (title) out.push({id: meta.id, title, folders: [plainPath(meta.cwd)], at: (await stat(file)).mtimeMs});
  } catch { /* unlesbar: auslassen */ }
  return out;
}
/** Der Git-Ordner hinter einem Ordner, auch bei Unterordnern und Worktrees. */
export async function repoOf(folder) {
  let at = path.resolve(folder); while (!existsSync(path.join(at, '.git'))) { const up = path.dirname(at); if (up === at) return null; at = up; }
  const r = await run('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {cwd: at, timeout: 10_000}); return r.code === 0 ? path.resolve(r.out.trim()) : null;
}
export const claudeHome = () => process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), '.claude'), codexHomeDir = () => process.env.CODEX_HOME || path.join(homedir(), '.codex');

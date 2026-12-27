import {createHash} from 'node:crypto';
import {appendFile, readFile} from 'node:fs/promises';
import path from 'node:path';

const mark = (before, entry) => createHash('sha256').update(before + JSON.stringify(entry)).digest('hex').slice(0, 24);
/** Protokoll: nur anhängen, nie ändern. Jede Zeile enthält die Prüfsumme der vorherigen, darum fällt eine geänderte Zeile auf. */
export class Audit {
  constructor(home) { this.file = path.join(home, 'protokoll.jsonl'); this.chain = Promise.resolve(); this.last = null; }
  async all() { return (await readFile(this.file, 'utf8').catch(error => { if (error.code === 'ENOENT') return ''; throw error; })).split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return {entry: {at: 0, by: '?', what: 'Zeile nicht lesbar'}, mark: ''}; } }); }
  add(entry) {
    const job = async () => { this.last ??= (await this.all()).at(-1)?.mark ?? ''; const clean = {at: Date.now(), ...entry}; const next = mark(this.last, clean); await appendFile(this.file, `${JSON.stringify({entry: clean, mark: next})}\n`, {mode: 0o600}); this.last = next; };
    return this.chain = this.chain.then(job, job);
  }
  async read(most = 300) {
    await this.chain.catch(() => {}); const rows = await this.all(); let before = '', whole = true;
    for (const r of rows) { if (r.mark !== mark(before, r.entry)) whole = false; before = r.mark; }
    return {whole, count: rows.length, list: rows.slice(-most).reverse().map(r => r.entry)};
  }
}

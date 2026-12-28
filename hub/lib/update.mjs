/** RED Loop aktualisiert sich selbst: neuen Stand holen, zuerst probeweise starten, dann umschalten und neu starten. */
import {spawn} from 'node:child_process';
import {access, readFile, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {killAll, run} from './exec.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url)), quiet = {...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never'};
const git = async (cwd, args) => { const r = await run('git', args, {cwd, timeout: 120_000, env: quiet}); return {ok: r.code === 0, text: r.out.trim()}; };
/** Ein Fenster oder ein Doppelklick startet anders als der automatische Start: Der startet nach Code 75 selbst neu. */
export const AGAIN = 75, supervised = (env = process.env) => Boolean(env.RED_LOOP_QUIET && !env.RED_LOOP_AGAIN);
export const update = {
  updateRoot: ROOT,
  updateView() { const f = this.fresh; return {at: f?.at ?? null, ready: Boolean(f?.next), news: f?.news ?? [], stuck: f?.stuck ?? null, busy: this.updating === true}; },
  /** Für den Knopf oben: nur zeigen, wenn sich RED Loop selbst geändert hat, nicht bloss Webseite oder Tests. */
  updateHint() { const f = this.fresh; return {now: this.standing ?? null, ready: Boolean(f?.next && f.app), wanted: this.updateWanted === true, busy: this.updating === true || this.restarting === true, error: this.updateError ?? null}; },
  async updateStand() { const r = await git(this.updateRoot, ['rev-parse', 'HEAD']); this.standing = r.ok ? r.text : null; this.emit('change'); },
  /** Sucht von selbst. Ohne Internet oder ohne Git bleibt es still. */
  async updateWatch() { if (this.updating || this.updateWanted) return; const before = JSON.stringify(this.updateHint()); await this.updateCheck().catch(() => {}); if (JSON.stringify(this.updateHint()) !== before) this.emit('change'); },
  /** Ein Klick genügt: Läuft noch etwas, beginnt nichts Neues, und das Update folgt gleich danach. */
  updateSoon() { if (!this.fresh?.next) throw new Error('Es gibt nichts Neues'); if (this.fresh.stuck) throw new Error(this.fresh.stuck); this.updateWanted = true; this.updateError = null; this.updateGo(); this.emit('change'); return this.updateHint(); },
  updateGo() {
    if (!this.updateWanted || this.updating || this.running.size || this.duoBusy()) return; this.updateWanted = false;
    this.updated = this.updateNow().catch(error => { this.updateError = error.message; this.log('warn', `Update: ${error.message}`); }).finally(() => { this.emit('change'); this.tick(); }); this.emit('change');
  },
  async updateCheck() {
    const root = this.updateRoot; if (!await access(path.join(root, '.git')).then(() => true, () => false)) throw new Error('Dieser Ordner kommt nicht direkt von GitHub. Mit dem Installer geht das Update auf Knopfdruck');
    const branch = (await git(root, ['rev-parse', '--abbrev-ref', 'HEAD'])).text; if (branch === 'HEAD') throw new Error('Dieser Ordner steht auf einem festen Stand und kann sich nicht selbst aktualisieren');
    const tip = async name => (await git(root, ['fetch', '--quiet', 'origin', name])).ok ? (await git(root, ['rev-parse', 'FETCH_HEAD'])).text : null, own = await tip(branch), main = branch === 'main' ? null : await tip('main'); if (!own && !main) throw new Error('GitHub ist nicht erreichbar oder du bist dort nicht angemeldet');
    // Ältere Installationen stehen auf einem Arbeitszweig. Ist der Hauptzweig weiter, gilt der.
    const next = main && (!own || (await git(root, ['merge-base', '--is-ancestor', own, main])).ok) ? main : own; if ((await git(root, ['merge-base', '--is-ancestor', next, 'HEAD'])).ok) { this.fresh = {at: Date.now(), next: null, news: [], stuck: null}; return this.updateView(); }
    const dirty = (await git(root, ['status', '--porcelain', '--untracked-files=no'])).text, news = (await git(root, ['log', '--format=%s', '-n', '30', `HEAD..${next}`])).text.split('\n').filter(Boolean);
    const app = !(await git(root, ['diff', '--quiet', `HEAD...${next}`, '--', 'hub'])).ok;
    this.fresh = {at: Date.now(), next, news, app, stuck: next === this.config.updateSkip ? 'Dieser Stand lief auf diesem Rechner nicht. RED Loop wartet auf den nächsten' : dirty ? 'In diesem Ordner sind Dateien geändert. RED Loop überschreibt sie nicht' : !(await git(root, ['merge-base', '--is-ancestor', 'HEAD', next])).ok ? 'Dieser Ordner hat eigene Commits. Bitte von Hand zusammenführen' : null}; return this.updateView();
  },
  /** Der neue Stand muss zuerst in einem eigenen Ordner starten können. Erst dann wird umgeschaltet. */
  async updateNow() {
    if (this.updating) throw new Error('Das Update läuft schon'); if (this.running.size) throw new Error('Zuerst die laufenden Aufträge fertig machen lassen oder stoppen'); if (!this.fresh?.next) throw new Error('Es gibt nichts Neues'); if (this.fresh.stuck) throw new Error(this.fresh.stuck);
    this.updating = true; this.restarting = false; const {next} = this.fresh, root = this.updateRoot, trial = path.join(this.store.home, 'update'), clean = async () => { await git(root, ['worktree', 'remove', '--force', trial]); await rm(trial, {recursive: true, force: true}); await git(root, ['worktree', 'prune']); };
    try {
      await clean(); if (!(await git(root, ['worktree', 'add', '--detach', '--quiet', trial, next])).ok) throw new Error('Der neue Stand liess sich nicht auspacken');
      const test = await run(process.execPath, [path.join(trial, 'hub', 'server.mjs')], {cwd: trial, timeout: 30_000, env: {...process.env, RED_LOOP_PROBE: '1', RED_LOOP_HOME: path.join(trial, '.probe')}});
      if (test.code !== 0 || !/RED Loop ist bereit/.test(test.out)) throw new Error('Der neue Stand startet nicht. Es bleibt alles beim Alten');
      if (this.running.size) throw new Error('Inzwischen läuft ein Auftrag. Bitte danach nochmals versuchen'); const from = (await git(root, ['rev-parse', 'HEAD'])).text; if (!(await git(root, ['merge', '--ff-only', '--quiet', next])).ok) throw new Error('Der Ordner liess sich nicht aktualisieren. Es bleibt alles beim Alten');
      // Bis zum Neustart darf nichts mehr beginnen, sonst würde es gleich wieder abgebrochen.
      await writeFile(this.updateFile(), JSON.stringify({from, to: next, starts: 0}), {mode: 0o600}); this.restarting = true; this.fresh = null; await this.protocol('RED Loop aktualisiert'); this.log('done', 'Aktualisiert, RED Loop startet neu'); setTimeout(() => this.restart(), 500); return {ok: true};
    } finally { await clean().catch(() => {}); this.updating = false; }
  },
  updateFile() { return path.join(this.store.home, 'update-probe.json'); },
  /** Nach einem Update: Beginnt RED Loop dreimal neu, ohne drei Minuten durchzuhalten, geht es auf den alten Stand zurück. Dieser neue Stand wird nicht nochmals angeboten. */
  async updateBoot({steady = 180_000} = {}) {
    let p; try { p = JSON.parse(await readFile(this.updateFile(), 'utf8')); } catch { return null; } const hash = /^[0-9a-f]{40}$/; if (!hash.test(p?.from) || !hash.test(p?.to)) { await rm(this.updateFile(), {force: true}); return null; }
    const root = this.updateRoot, head = (await git(root, ['rev-parse', 'HEAD'])).text; if (head !== p.to) { await rm(this.updateFile(), {force: true}); return null; }
    if (p.starts >= 3) {
      await rm(this.updateFile(), {force: true}); const back = await git(root, ['reset', '--keep', p.from]); if (!back.ok) { this.log('error', 'Der neue Stand läuft nicht rund, aber der alte liess sich nicht zurückholen'); return null; }
      this.config.updateSkip = p.to; await this.store.saveConfig(); await this.protocol('Update zurückgenommen'); this.log('warn', 'Der neue Stand lief nicht. RED Loop ist auf dem alten Stand zurück'); this.notify('Das Update lief nicht rund. RED Loop ist wieder auf dem alten Stand.'); setTimeout(() => this.restart(), 500); return 'zurueck';
    }
    await writeFile(this.updateFile(), JSON.stringify({...p, starts: p.starts + 1}), {mode: 0o600}); setTimeout(() => { if (!this.restarting) rm(this.updateFile(), {force: true}).catch(() => {}); }, steady).unref(); return 'probe';
  },
  async restart() {
    await this.store.saveState().catch(() => {}); this.leaving?.(); killAll(); if (supervised()) process.exit(AGAIN);
    const {RED_LOOP_OPEN, ...env} = process.env; spawn(process.execPath, process.argv.slice(1), {detached: true, stdio: 'ignore', windowsHide: true, env: {...env, RED_LOOP_AGAIN: '1', RED_LOOP_QUIET: '1'}}).unref(); process.exit(0);
  },
};

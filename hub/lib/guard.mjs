import {run} from './exec.mjs';
import {judgePackage, newPackages} from './packages.mjs';
import {READS, PLANS} from './hub.mjs';
import {KINDS, ROLES, STEPS} from './roles.mjs';

export const RIGHTS = {change: 'KIs dürfen Code ändern', run: 'Befehle dürfen laufen (Tests, Einrichten, Bilder)', web: 'KIs dürfen im Internet nachsehen', apps: 'KIs dürfen verbundene Apps benutzen', push: 'Freigegebenes geht zu GitHub', cloud: 'KIs im Internet dürfen mitlesen (Claude, Codex, Gemini)'};
export const readRights = input => Object.fromEntries(Object.keys(RIGHTS).map(k => [k, input?.[k] !== false]));

export const guard = {
  may(task, right) { const p = this.state.projects.find(x => x.id === (task.project ?? task)); return p?.rights?.[right] !== false; },
  checkRights(project, kind) {
    if (!this.may(project, 'cloud') && (!READS.includes(kind) || KINDS[kind].steps.some(s => ROLES[STEPS[s]?.role]?.writes))) throw new Error('Dieses Projekt ist privat. Hier antwortet nur die KI auf deinem Rechner, und die ändert keinen Code. Das stellst du unter Projekte bei den Rechten um');
    if (!this.may(project, 'change') && !READS.includes(kind) && !PLANS.includes(kind)) throw new Error('In diesem Projekt dürfen KIs nichts ändern. Das stellst du unter Projekte bei den Rechten um');
    if (!this.may(project, 'run') && ['check', 'walk', 'store', 'release', 'update', 'bisect', 'cover', 'script', 'extra', 'phone', 'clip', 'site', 'translate', 'tough', 'links', 'record', 'flows', 'leak', 'measure', 'dbtest', 'guide'].includes(kind)) throw new Error('In diesem Projekt dürfen keine Befehle laufen. Das stellst du unter Projekte bei den Rechten um');
  },
  /** Hält alles sofort an: laufende Aufträge, Installationen und Vergleiche. Nichts geht verloren, jeder Auftrag lässt sich fortsetzen. */
  async stopAll() {
    this.state.paused = true; const ids = [...this.running.keys()]; this.stopInstall?.(); this.benchStop?.(); this.roaming?.abort.abort();
    await Promise.all([this.duoStopAll(), ...ids.map(id => this.stop(id).catch(() => {}))]); this.log('warn', `Not-Stopp: ${ids.length ? `${ids.length} ${ids.length === 1 ? 'Auftrag' : 'Aufträge'} angehalten` : 'es lief kein Auftrag'}`); await this.protocol('Not-Stopp'); await this.changed(); return {stopped: ids.length};
  },
  /** Viele gelöschte Dateien fallen in einer langen Änderung kaum auf. */
  async countDeleted(task) {
    const files = (await run('git', ['diff', '--name-only', '-z', '--diff-filter=D', '-M', `${task.base}..HEAD`], {cwd: task.worktree})).out.split('\0').filter(Boolean), all = (await run('git', ['ls-tree', '-r', '--name-only', '-z', task.base], {cwd: task.worktree, maxOutput: 20_000_000})).out.split('\0').length - 1;
    task.deleted = files.length >= 8 || (files.length >= 3 && files.length / all >= .15) ? {n: files.length, all, names: files.slice(0, 12)} : null; if (task.deleted) this.log('warn', `Der Auftrag löscht ${files.length} von ${all} Dateien`, task);
  },
  /** Läuft vor den Tests. Ist ein neues Paket auffällig, wartet der Auftrag auf eine Antwort. */
  async checkPackages(task) {
    if (task.kind === 'check' || !task.base) return null; const seen = task.packages ??= {}, fresh = (await newPackages(task.worktree, task.base)).filter(p => !seen[`${p.kind}:${p.name}:${p.wanted}`]); if (!fresh.length) return null;
    const judged = await Promise.all(fresh.map(async p => ({...p, bad: await judgePackage(p, {get: this.fetchPackages ?? fetch})}))), bad = judged.filter(p => p.bad.length); for (const p of judged) if (!p.bad.length) { seen[`${p.kind}:${p.name}:${p.wanted}`] = 'ok'; if (!task.notes.includes(`Neues Paket: ${p.name}`)) task.notes.push(`Neues Paket: ${p.name}`); }
    if (!bad.length) return null; this.log('warn', `Neue Pakete brauchen deine Zustimmung: ${bad.map(p => p.name).join(', ')}`, task);
    Object.assign(task, {asks: 'pakete', asked: bad.map(p => `${p.kind}:${p.name}:${p.wanted}`), questions: bad.map(p => `${p.kind === 'script' ? 'Neues Script' : 'Neues Paket'} «${p.name}» ${p.bad.join('; ')}`)}); return {status: 'frage'};
  },
  answerPackages(task, yes) {
    for (const key of task.asked ?? []) if (yes) (task.packages ??= {})[key] = 'erlaubt';
    if (!yes) { task.problem = `Der Besitzer erlaubt das nicht. Entferne es und löse die Aufgabe ohne:\n${task.questions.map(q => `- ${q}`).join('\n')}`; task.steps.splice(task.step, 0, 'fix'); } else task.notes.push(`Von dir erlaubt: ${task.asked.map(k => k.split(':')[1]).join(', ')}`);
    this.protocol(yes ? 'Neue Pakete erlaubt' : 'Neue Pakete abgelehnt', task); Object.assign(task, {asks: null, asked: null, questions: null, status: 'wartet', updated: Date.now()});
  },
};

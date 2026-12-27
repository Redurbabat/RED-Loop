import {access, mkdir} from 'node:fs/promises';
import path from 'node:path';
import {run} from './exec.mjs';
import {git, githubUrl} from './git.mjs';
import {expandHome} from './store.mjs';

const env = {...process.env, GH_PROMPT_DISABLED: '1', GIT_TERMINAL_PROMPT: '0', NO_COLOR: '1'};
/** Häufige Fehler in einfachem Deutsch, sonst der Satz der GitHub CLI. */
const PLAIN = [[/HTTP 401|Bad credentials|gh auth login/i, 'GitHub: Die Anmeldung gilt nicht mehr. Melde dich neu an.'], [/rate limit|HTTP 429/i, 'GitHub: Zu viele Anfragen. Versuch es in einer Stunde wieder.'], [/HTTP 403/, 'GitHub erlaubt das mit dieser Anmeldung nicht. Melde dich neu an oder prüfe die Rechte.'], [/HTTP 5\d\d/, 'GitHub hat gerade eine Störung. Versuch es später wieder.'], [/could not resolve|error connecting|dial tcp|timeout/i, 'GitHub ist nicht erreichbar. Prüfe das Internet.']];
const failed = r => new Error(r.reason === 'start' ? 'GitHub CLI (gh) ist nicht installiert' : PLAIN.find(([sign]) => sign.test(r.out))?.[1] ?? `GitHub: ${(r.out.match(/gh: (.+)/)?.[1] ?? r.out.trim().split('\n').at(-1)).slice(0, 200) || 'keine Antwort'}`);
/** Die Anmeldung gehört der GitHub CLI. RED Loop sieht und speichert keinen Schlüssel. */
export class GitHub {
  constructor(config) { this.config = config; this.login = null; }
  async status() {
    if (this.login?.code) return {installed: true, user: null, code: this.login.code, url: 'https://github.com/login/device'};
    const r = await run('gh', ['api', 'user', '--jq', '.login'], {env, timeout: 20_000}), note = this.note ?? null;
    if (r.code === 0 && /^[\w-]+$/.test(r.out.trim())) return {installed: true, user: r.out.trim()};
    return {installed: r.reason !== 'start', user: null, note};
  }
  /** Startet die Anmeldung im Browser und gibt den Code zurück, den man dort eingibt. */
  async signIn() {
    if (this.login) return this.login.ready;
    this.note = null; const login = this.login = {code: null, abort: new AbortController()};
    login.ready = new Promise((yes, no) => {
      run('gh', ['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--skip-ssh-key', '--web'], {env, timeout: 15 * 60_000, signal: login.abort.signal, onLine: line => { const code = line.match(/\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/)?.[0]; if (code) { login.code = code; yes({code, url: 'https://github.com/login/device'}); } }})
        .then(async r => { if (r.code === 0) await run('gh', ['auth', 'setup-git', '--hostname', 'github.com'], {env}); else if (r.reason !== 'stopped') this.note = 'Die Anmeldung wurde nicht abgeschlossen'; this.login = null; no(failed(r)); });
    });
    return login.ready;
  }
  cancel() { this.login?.abort.abort(); this.login = null; }
  async repos() {
    const all = [];
    for (let page = 1; page <= 4; page++) {
      const r = await run('gh', ['api', `user/repos?per_page=100&sort=pushed&page=${page}`, '--jq', '[.[]|{name:.full_name,private,pushed:.pushed_at,does:.description}]'], {env, timeout: 30_000}); if (r.code !== 0) throw failed(r);
      const list = JSON.parse(r.out); all.push(...list); if (list.length < 100) break;
    }
    return all;
  }
  /** Holt ein Repo auf diesen Rechner. Liegt es schon da, wird dieser Ordner benutzt. */
  async fetch(name) {
    if (typeof name !== 'string' || !/^[\w-]+\/[\w.-]+$/.test(name) || /\/\.{1,2}$/.test(name)) throw new Error('Unbekanntes Repo');
    const root = expandHome(this.config.reposDir), folder = path.join(root, name.split('/')[1]), url = `https://github.com/${name}`;
    if (await access(folder).then(() => true, () => false)) {
      if ((await githubUrl(folder))?.toLowerCase() !== url.toLowerCase()) throw new Error(`Der Ordner ${folder} ist schon belegt`);
      return folder;
    }
    await mkdir(root, {recursive: true});
    const r = await run('git', ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential', 'clone', '--', `${url}.git`, folder], {env, timeout: 20 * 60_000}); if (r.code !== 0) throw failed(r);
    await git(folder, ['config', 'credential.https://github.com.helper', '!gh auth git-credential']); return folder;
  }
}

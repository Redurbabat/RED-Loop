/** Messung: welche Marke lässt den Weg sehen, aber Nachbarn zu? Nur für GitHub, wird wieder entfernt. */
import {spawn} from 'node:child_process'; import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs'; import {tmpdir} from 'node:os'; import path from 'node:path';
import {winBox} from '../hub/lib/winbox.mjs'; import {powershell} from '../hub/lib/windows.mjs';
const NR = '(ML;OICI;NRNW;;;ME)', V = {
  'A sichtbar+vererbt': 'S:(ML;;NW;;;ME)(ML;OICIIO;NRNW;;;ME)', 'B vererbt zuerst': 'S:(ML;OICIIO;NRNW;;;ME)(ML;;NW;;;ME)', 'C nur vererbt': 'S:(ML;OICIIO;NRNW;;;ME)', 'D geschuetzt': 'S:P(ML;;NW;;;ME)(ML;OICIIO;NRNW;;;ME)', 'E nur sichtbar': 'S:(ML;;NW;;;ME)', 'F zu (alt)': 'S:' + NR};
const ps = (script, env) => new Promise(r => { const [f, a] = powershell(script), c = spawn(f, a, {env: {...process.env, ...env}, windowsHide: true}); let o = ''; c.stdout.on('data', d => o += d); c.stderr.on('data', d => o += d); c.on('close', () => r(o.trim())); });
const one = async ([name, sddl]) => {
  const home = mkdtempSync(path.join(tmpdir(), 'probe-')), hubHome = path.join(home, '.red-loop'), way = path.join(hubHome, 'worktrees'), cwd = path.join(way, 'x'), y = path.join(way, 'y'), late = path.join(way, 'spaet'); mkdirSync(cwd, {recursive: true}); mkdirSync(y); writeFileSync(path.join(y, 'z'), 'fremd');
  const go = async command => { const b = await winBox({command, cwd, hubHome, home, env: process.env}); const i = b.args.length - 1, s = Buffer.from(b.args[i], 'base64').toString('utf16le').replace("S:(ML;;NW;;;ME)(ML;OICIIO;NRNW;;;ME)", sddl); b.args[i] = Buffer.from(s, 'utf16le').toString('base64'); return new Promise(r => { const c = spawn(b.file, b.args, {cwd, env: b.env, windowsHide: true}); let o = ''; c.stdout.on('data', d => o += d); c.stderr.on('data', d => o += d); c.on('close', k => r(k + ' ' + o.trim().replace(/\s+/g, ' ').slice(0, 230))); }); };
  const commit = await go('git init -q r && cd r && git -c user.name=a -c user.email=a@b commit --allow-empty -qm x && echo COMMIT'); mkdirSync(late); writeFileSync(path.join(late, 'z'), 'fremd');
  const list = await ps(`foreach ($p in ($env:P -split '\\|')) { (icacls $p | Select-String 'Mandatory|Label') -join ' ; ' | % { "   $(Split-Path $p -Leaf): $_" } }`, {P: [way, y, path.join(y, 'z'), late, path.join(late, 'z'), cwd].join('|')});
  return [`== ${name}`, '  commit ' + commit, '  alt    ' + await go('cat ../y/z'), '  neu    ' + await go('cat ../spaet/z; ls ..'), '  node   ' + await go(`node -e "console.log(require('fs').realpathSync('.'), require('fs').realpathSync.native('.'))"`), list].join('\n');
};
for (const v of Object.entries(V)) console.log(await one(v));

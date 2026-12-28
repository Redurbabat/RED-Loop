/** Alle Tests der Steuerzentrale, so schnell wie der Rechner es verträgt: Was Chrome braucht, läuft einzeln in einer eigenen Spur, der Rest daneben gleichzeitig.
 *  node scripts/hub-tests.mjs [Teil vom Dateinamen …] */
import {spawn} from 'node:child_process';
import {readFileSync, readdirSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), want = process.argv.slice(2);
const files = readdirSync(path.join(ROOT, 'tests')).filter(f => /^mac-hub.*\.test\.mjs$/.test(f) && (!want.length || want.some(w => f.includes(w)))).map(f => `tests/${f}`); if (!files.length) { console.error('Kein Test passt dazu'); process.exit(1); }
const chrome = files.filter(f => /openChrome|findChrome/.test(readFileSync(path.join(ROOT, f), 'utf8'))), rest = files.filter(f => !chrome.includes(f)), began = Date.now();
const lane = (name, list, width) => new Promise(done => {
  if (!list.length) return done({name, code: 0, sums: {}}); let out = ''; const child = spawn(process.execPath, ['--test', '--test-timeout=240000', '--test-reporter=spec', `--test-concurrency=${width}`, ...list], {cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe']});
  for (const s of [child.stdout, child.stderr]) s.setEncoding('utf8').on('data', t => { out += t; }); child.on('close', code => {
    const sums = Object.fromEntries([...out.matchAll(/^ℹ (tests|pass|fail|cancelled|skipped) (\d+)$/gm)].map(m => [m[1], Number(m[2])])); if (code) console.log(out.slice(Math.max(0, out.indexOf('✖ failing tests:')))); console.log(`${name}: ${sums.pass ?? 0} grün, ${sums.fail ?? 0} rot, ${sums.cancelled ?? 0} abgebrochen, ${sums.skipped ?? 0} ausgelassen, ${Math.round((Date.now() - began) / 1000)} s`); done({name, code, sums}); });
});
// Jede Testdatei startet selbst Programme. Ein Drittel der Kerne lässt dafür Platz, sonst wird es langsamer statt schneller.
const all = await Promise.all([lane('Mit Chrome', chrome, 1), lane('Ohne Chrome', rest, Math.max(2, Math.min(5, Math.floor(os.availableParallelism() / 3))))]);
console.log(`Zusammen: ${all.reduce((n, x) => n + (x.sums.tests ?? 0), 0)} Tests in ${Math.round((Date.now() - began) / 1000)} s`); process.exit(all.some(x => x.code) ? 1 : 0);

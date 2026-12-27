import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {app, clear, program, sh, tempDir} from './mac-hub-helfer.mjs';
import {run} from '../hub/lib/exec.mjs';

const root = process.getuid?.() === 0, file = fileURLToPath(new URL('../hub/installer/server.sh', import.meta.url));
test('Server-Installer: Dienst anlegen, aktualisieren, entfernen, nie als root', {skip: process.platform !== 'linux' && 'nur unter Linux'}, async t => {
  if (root) { const r = await run('bash', [file]); assert.equal(r.code, 1); assert.match(r.out, /nicht als root/); }
  const dir = tempDir('server'), bin = path.join(dir, 'bin'); t.after(() => clear(dir)); const src = app(dir, 'quelle', {'hub/server.mjs': "if (process.env.RED_LOOP_LINK) console.log('http://127.0.0.1:' + process.env.RED_LOOP_PORT + '/#token=probe');\n"});
  program(bin, 'systemctl', `echo "$@" >> '${dir}/rufe'`); program(bin, 'loginctl', 'exit 1'); program(bin, 'id', '[ "$1" = -un ] && echo red || echo 1000'); program(bin, 'sleep', ':');
  const env = {...process.env, HOME: dir, XDG_CONFIG_HOME: '', PATH: `${bin}:${path.dirname(process.execPath)}:${process.env.PATH}`, RED_LOOP_SOURCE: src, RED_LOOP_PORT: '7991', RED_LOOP_FOLDER: path.join(dir, 'RED-Loop')}, go = (...a) => run('bash', [file, ...a], {env});
  const a = await go(); assert.equal(a.code, 0, a.out); assert.match(a.out, /#token=probe/); assert.match(a.out, /sudo loginctl enable-linger red/); const unit = path.join(dir, '.config/systemd/user/red-loop.service'); assert.match(readFileSync(unit, 'utf8'), /ExecStart=\S+node hub\/server\.mjs/); assert.match(readFileSync(path.join(dir, 'rufe'), 'utf8'), /--user restart red-loop/);
  sh(src, 'commit', '-qm', 'neu', '--allow-empty'); assert.equal((await go()).code, 0); assert.equal(sh(path.join(dir, 'RED-Loop'), 'log', '-1', '--format=%s'), 'neu');
  const bad = await run('bash', [file], {env: {...env, RED_LOOP_FOLDER: path.join(dir, 'a b')}}); assert.equal(bad.code, 1); const off = await go('--weg'); assert.equal(off.code, 0, off.out); assert.throws(() => readFileSync(unit));
});

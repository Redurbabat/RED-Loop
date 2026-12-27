import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {good, program, setup, until} from './mac-hub-helfer.mjs';

/** Nachgestelltes Claude Code: zeigt den Link, nimmt den Code, merkt sich das Konto je Ordner. */
async function start(t, max = 'max@example.com') {
  const {hub, dir} = await setup(t, good), bin = path.join(dir, 'bin'), old = {...process.env}; hub.config.claudeProDir = path.join(dir, 'pro');
  program(bin, 'claude', `case "$1 $2" in
"auth login") echo "$*" >> "$KONTO/rufe"; echo "Opening browser to sign in…"; echo "https://claude.ai/oauth/authorize?a=1"; printf "Paste code here if prompted > "; read code
  case "$code" in falsch*) echo "Couldn't log in: Invalid code"; exit 1;; esac
  mkdir -p "$CLAUDE_CONFIG_DIR"; echo "$code" | cut -d# -f1 > "$CLAUDE_CONFIG_DIR/konto";;
"auth status") if [ -n "$CLAUDE_CONFIG_DIR" ]; then mail=$(cat "$CLAUDE_CONFIG_DIR/konto" 2>/dev/null); else mail=${max}; fi
  [ -z "$mail" ] && { echo '{"loggedIn": false}'; exit 1; }; echo "{\\"loggedIn\\": true, \\"email\\": \\"$mail\\", \\"subscriptionType\\": \\"pro\\"}";;
*) echo 2.0;; esac`);
  delete process.env.CLAUDE_CONFIG_DIR; process.env.KONTO = dir.replaceAll('\\', '/'); process.env.PATH = `${bin}${path.delimiter}${old.PATH}`; t.after(() => { process.env.PATH = old.PATH; delete process.env.KONTO; if (old.CLAUDE_CONFIG_DIR) process.env.CLAUDE_CONFIG_DIR = old.CLAUDE_CONFIG_DIR; hub.signStop(); }); return {hub, dir};
}
const link = hub => until(() => hub.signView()?.step === 'open');
test('Konto: Claude Pro ohne Terminal anmelden, mit Link und Code', async t => {
  const {hub} = await start(t); assert.equal(hub.signIn('claude-pro', 'pro@example.com').step, 'start'); await link(hub); assert.equal(hub.signView().url, 'https://claude.ai/oauth/authorize?a=1'); assert.ok(!('write' in hub.signView()));
  assert.throws(() => hub.signCode('a b\nc'), /gültiger Code/); hub.signCode('pro.konto#abc'); await hub.signed; const s = hub.signView(); assert.equal(s.step, 'done', s.error); assert.equal(s.mail, 'pro.konto'); assert.equal(s.plan, 'pro'); assert.ok(!hub.logs.some(l => /oauth|#abc/.test(l.text)));
});
test('Konto: dasselbe Konto wie Claude Max fällt auf', async t => {
  const {hub} = await start(t, 'gleich'); hub.signIn('claude-pro'); await link(hub); hub.signCode('gleich#abc'); await hub.signed; assert.equal(hub.signView().step, 'same'); assert.match(hub.signView().other, /Claude Max/); const who = await hub.signWho(); assert.equal(who['claude-pro'].mail, 'gleich'); assert.equal(who['claude-max'].mail, 'gleich');
});
test('Konto: falscher Code, falsche Eingaben und Abbrechen', async t => {
  const {hub} = await start(t); assert.throws(() => hub.signIn('codex'), /nicht/); assert.throws(() => hub.signIn('claude-pro', '--sso'), /E-Mail/); assert.throws(() => hub.signCode('abcdef'), /läuft nicht mehr/);
  hub.signIn('claude-pro'); await link(hub); hub.signCode('falsch#abc'); await hub.signed; assert.match(hub.signView().error, /Invalid code/); hub.signIn('claude-pro'); await link(hub); const work = hub.signed; hub.signStop(); await work; assert.equal(hub.signView(), null);
});

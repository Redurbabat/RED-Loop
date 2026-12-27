import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';

// Alter Fehler: Zwei Bausteine hatten eine Funktion mit gleichem Namen, die neuere verdrängte still die ältere.
test('Kein Baustein des Servers überschreibt die Funktion eines anderen', async () => {
  const dir = new URL('../hub/lib/', import.meta.url), text = readFileSync(new URL('hub.mjs', dir), 'utf8'), names = text.match(/Object\.assign\(Hub\.prototype, ([^{]+), \{/)[1].split(', '), from = {}, twice = [];
  const {Hub} = await import('../hub/lib/hub.mjs'), own = new Set([...text.matchAll(/^  (?:async |get )?(\w+)\([^)]*.*\{/gm)].map(m => m[1])); assert.ok(Hub && names.length > 20);
  for (const n of names) { const [, file] = text.match(new RegExp(`import \\{[^}]*\\b${n}\\b[^}]*\\} from '\\./([\\w-]+\\.mjs)'`)) ?? []; assert.ok(file, n); for (const k of Object.keys((await import(new URL(file, dir)))[n])) { if (from[k] || own.has(k)) twice.push(`${k}: ${from[k] ?? 'hub'} und ${n}`); from[k] = n; } }
  assert.deepEqual(twice, []); assert.ok(readdirSync(dir).length);
});

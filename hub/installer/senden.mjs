/** Öffnet RED Loop mit einem Ort aus dem Explorer oder einer Seite aus der Sprungliste. Läuft es nicht, startet es vorher. */
import {spawn} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {openDashboard} from '../lib/mac.mjs';

const {RED_LOOP_PAGE: page = '', RED_LOOP_PLACE: place = '', RED_LOOP_PORT: port = '7878', RED_LOOP_SAID: said} = process.env, base = `http://127.0.0.1:${port}/`;
const link = base + (/^[a-z]+$/.test(page) ? `#${page}` : place ? `#neu?ordner=${encodeURIComponent(place)}` : ''), up = () => fetch(base, {signal: AbortSignal.timeout(2000)}).then(r => r.ok, () => false);
if (!await up()) {
  const {RED_LOOP_PAGE, RED_LOOP_PLACE, ...env} = process.env; spawn(process.execPath, ['hub/server.mjs'], {cwd: fileURLToPath(new URL('../..', import.meta.url)), detached: true, stdio: 'ignore', windowsHide: true, env}).unref();
  for (let i = 0; i < 40 && !await up(); i++) await new Promise(r => setTimeout(r, 500));
}
if (said) writeFileSync(said, link); else await openDashboard(link);

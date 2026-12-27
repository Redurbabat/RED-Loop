/** Programme für Windows und Mac durchklicken: über die Bedienungshilfen, so wie ein Vorleser sie sieht. */
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import path from 'node:path';
import {run} from './exec.mjs';
import {isWin, killTree, powershell} from './windows.mjs';
import {RISKY} from './walk.mjs';

const LEAVE = /^(beenden|schliessen|schließen|close|exit|quit|abmelden|minimieren|maximieren|minimize|maximize|verkleinern|vergrössern|vergrößern|wiederherstellen|restore)\b/i;
/** Läuft die ganze Zeit mit und beantwortet Zeile für Zeile. Gedrückt wird nebenher, sonst hielte ein offenes Fenster alles an. */
const WIN = `
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false; Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Drawing
Add-Type -Namespace Red -Name Win -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint f);'; [void][Red.Win]::SetProcessDPIAware()
$A = [Windows.Automation.AutomationElement]; $all = [Windows.Automation.Condition]::TrueCondition; $exe = $env:RED_LOOP_EXE; $script:list = @()
function Ids { @(Get-Process | Where-Object { try { $_.Path -eq $exe } catch { $false } } | ForEach-Object { $_.Id }) }
function Wins { $ids = Ids; @($A::RootElement.FindAll('Children', $all) | Where-Object { $ids -contains $_.Current.ProcessId -and $_.Current.BoundingRectangle.Width -gt 0 }) }
function Pattern($e) { foreach ($p in [Windows.Automation.InvokePattern]::Pattern, [Windows.Automation.TogglePattern]::Pattern, [Windows.Automation.SelectionItemPattern]::Pattern, [Windows.Automation.ExpandCollapsePattern]::Pattern) { $o = $null; if ($e.TryGetCurrentPattern($p, [ref]$o)) { return $o } }; $null }
$press = { param($p) if ($p -is [Windows.Automation.InvokePattern]) { $p.Invoke() } elseif ($p -is [Windows.Automation.TogglePattern]) { $p.Toggle() } elseif ($p -is [Windows.Automation.SelectionItemPattern]) { $p.Select() } else { if ($p.Current.ExpandCollapseState -eq 'Expanded') { $p.Collapse() } else { $p.Expand() } } }
while ($null -ne ($line = [Console]::In.ReadLine())) { $q = $line | ConvertFrom-Json; $r = @{}
  try { switch ($q.do) {
    'look' { $script:list = @(); $out = @(); foreach ($w in Wins) { $bar = $w.FindFirst('Children', (New-Object Windows.Automation.PropertyCondition $A::ControlTypeProperty, ([Windows.Automation.ControlType]::TitleBar))); $skip = @(); if ($bar) { $skip = @($bar.FindAll('Descendants', $all) | ForEach-Object { $_.GetRuntimeId() -join '.' }) }
      foreach ($e in $w.FindAll('Descendants', $all)) { if ($script:list.Count -ge 500) { break }; try { $c = $e.Current; if ($c.IsOffscreen -or $skip -contains ($e.GetRuntimeId() -join '.')) { continue }; $b = $c.BoundingRectangle; if ($b.IsEmpty) { continue }; $p = Pattern $e; $v = ''; $o = $null; if ($e.TryGetCurrentPattern([Windows.Automation.TogglePattern]::Pattern, [ref]$o)) { $v = [string]$o.Current.ToggleState }; $script:list += ,$p; $out += @{role = $c.ControlType.ProgrammaticName -replace '^ControlType.', ''; label = [string]$c.Name; key = [string]$c.AutomationId; on = [bool]$c.IsEnabled; click = [bool]$p; state = $v; x = [int]$b.X; y = [int]$b.Y; w = [int]$b.Width; h = [int]$b.Height; win = [string]$w.Current.Name} } catch { } } }; $r.list = $out }
    'press' { $s = [PowerShell]::Create(); [void]$s.AddScript($press.ToString()).AddArgument($script:list[[int]$q.n]); [void]$s.BeginInvoke() }
    'shot' { $w = Wins | Select-Object -First 1; if ($w) { $b = $w.Current.BoundingRectangle; $m = New-Object Drawing.Bitmap ([int]$b.Width), ([int]$b.Height); $g = [Drawing.Graphics]::FromImage($m); $dc = $g.GetHdc(); [void][Red.Win]::PrintWindow([IntPtr]$w.Current.NativeWindowHandle, $dc, 2); $g.ReleaseHdc($dc); $g.Dispose(); $s = New-Object IO.MemoryStream; $m.Save($s, [Drawing.Imaging.ImageFormat]::Png); $m.Dispose(); $r.png = [Convert]::ToBase64String($s.ToArray()) } }
    'alive' { $r.n = @(Ids).Count }
    'stop' { foreach ($i in Ids) { Stop-Process -Id $i -Force -ErrorAction SilentlyContinue } }
  } } catch { $r.error = $_.Exception.Message }
  [Console]::Out.WriteLine(($r | ConvertTo-Json -Compress -Depth 4)); [Console]::Out.Flush() }`;
const MAC = `function run(argv) { const q = JSON.parse(argv[0]), se = Application('System Events'), out = [], items = [];
  for (const p of se.processes.whose({unixId: q.pid})()) for (const w of p.windows()) { const title = w.name() || '', deep = (e, n) => { if (n > 14 || out.length >= 400) return; for (const c of e.uiElements()) { let role = '', sub = ''; try { role = c.role(); sub = c.subrole() || ''; } catch (x) { continue; } if (/^AX(Close|Minimize|Zoom|FullScreen|Toolbar)Button$/.test(sub)) continue; try { const at = c.position(), size = c.size(), says = [() => c.title(), () => c.description(), () => c.name()].map(f => { try { return f() || ''; } catch (x) { return ''; } }).find(Boolean) || '', v = (() => { try { const v = c.value(); return v === null || v === undefined ? '' : String(v).slice(0, 200); } catch (x) { return ''; } })(), press = (() => { try { return c.actions().some(a => a.name() === 'AXPress'); } catch (x) { return false; } })(); items.push(c); out.push({role: role.replace(/^AX/, ''), label: String(role === 'AXStaticText' ? v || says : says), key: '', state: role === 'AXStaticText' ? '' : v, on: Boolean(c.enabled()), click: press, x: at[0], y: at[1], w: size[0], h: size[1], win: title}); } catch (x) { continue; } deep(c, n + 1); } }; deep(w, 0); }
  if (q.do === 'press') { items[q.n].actions.byName('AXPress').perform(); return '{}'; } const box = se.processes.whose({unixId: q.pid})().flatMap(p => p.windows()).map(w => [...w.position(), ...w.size()])[0] || null; return JSON.stringify({list: out, box}); }`;

/** Das eigentliche Programm im Paket einer Mac-App. */
export const macBinary = async (app, runner = run) => { if (!/\.app$/.test(app)) return app; const r = await runner('defaults', ['read', path.join(app, 'Contents', 'Info'), 'CFBundleExecutable']); if (r.code !== 0) throw new Error('Das ist keine gültige Mac-App'); return path.join(app, 'Contents', 'MacOS', r.out.trim()); };
export function winDesk(exe) {
  const [file, args] = powershell(WIN), child = spawn(file, args, {stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, env: {...process.env, RED_LOOP_EXE: exe}}), waiting = []; let dead = false; child.on('error', () => {}); child.stdin.on('error', () => {});
  createInterface({input: child.stdout}).on('line', l => { const w = waiting.shift(); if (!w) return; try { w(JSON.parse(l)); } catch { w({}); } }); child.once('exit', () => { dead = true; for (const w of waiting.splice(0)) w({error: 'Die Bedienungshilfe ist abgebrochen'}); });
  const ask = q => new Promise((yes, no) => { if (dead) return no(new Error('Die Bedienungshilfe ist abgebrochen')); const late = setTimeout(() => no(new Error('Das Programm antwortet nicht mehr')), 40_000); waiting.push(r => { clearTimeout(late); r.error ? no(new Error(r.error)) : yes(r); }); child.stdin.write(`${JSON.stringify(q)}\n`); });
  return {look: async () => [(await ask({do: 'look'})).list ?? []].flat(), press: n => ask({do: 'press', n}), shot: async () => { const {png} = await ask({do: 'shot'}); return png ? Buffer.from(png, 'base64') : null; }, alive: async () => (await ask({do: 'alive'})).n > 0, stop: () => ask({do: 'stop'}).catch(() => {}), close: () => killTree(child, 'SIGKILL')};
}
export function macDesk(exe, {temp}) {
  let box = null; const pids = async () => (await run('/bin/ps', ['-axo', 'pid=,comm='])).out.split('\n').map(l => l.trim().match(/^(\d+)\s+(.*)$/)).filter(m => m && m[2] === exe).map(m => Number(m[1]));
  const ask = async q => { const [pid] = await pids(); if (!pid) return {list: []}; const r = await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', MAC, JSON.stringify({...q, pid})], {timeout: 60_000, maxOutput: 5_000_000}); if (r.code !== 0) throw new Error(/-1719|-25211|assistive|Hilfszugriff/i.test(r.out) ? 'macOS erlaubt das Bedienen noch nicht. Erlaube unter Systemeinstellungen, Datenschutz, Bedienungshilfen das Programm, das RED Loop startet (zum Beispiel Terminal)' : `Das Programm antwortet nicht: ${r.out.trim().slice(-200)}`); const got = JSON.parse(r.out.slice(r.out.indexOf('{'))); if (got.box) box = got.box; return got; };
  return {look: async () => (await ask({do: 'look'})).list ?? [], press: n => ask({do: 'press', n}), shot: async () => { if (!box) return null; const {readFile, rm} = await import('node:fs/promises'), file = path.join(temp, 'fenster.png'); await run('/usr/sbin/screencapture', ['-x', '-R', box.join(','), file], {timeout: 20_000}); const data = await readFile(file).catch(() => null); await rm(file, {force: true}); return data; }, alive: async () => (await pids()).length > 0, stop: async () => { for (const p of await pids()) try { process.kill(p, 'SIGKILL'); } catch { /* schon weg */ } }, close() {}};
}
export const makeDesk = (exe, options) => isWin ? winDesk(exe) : macDesk(exe, options);

const id = n => `${n.role}|${n.key}|${n.label}`, sight = list => JSON.stringify(list.map(n => [n.role, n.label, n.state, n.on, n.win, n.x, n.y, n.w, n.h]));
/** `start` öffnet das Programm. Nach jedem Druck, der etwas ändert, beginnt es neu, damit jeder Knopf vom gleichen Punkt aus geprüft wird. */
export async function walkDesk({desk, start, signal, log = () => {}, most = 40, time = 8 * 60_000, rest = 700, patience = 30_000}) {
  const until = Date.now() + time, wait = ms => new Promise(r => setTimeout(r, ms)), ok = () => !signal?.aborted && Date.now() < until && clicks < most, found = new Map(), photos = [], done = new Set(), risky = new Set(), views = new Set(), queue = []; let clicks = 0, now = [];
  const add = (level, what, where) => { const f = found.get(what); f ? f.where.add(where) : found.set(what, {level, what, where: new Set([where])}); }, one = (n, a, b) => `${n} ${n === 1 ? a : b}`;
  const open = async () => { await desk.stop(); await start(); const end = Date.now() + patience; for (;;) { if (signal?.aborted) return []; const list = await desk.look(); if (list.length) { await wait(rest); return desk.look(); } if (Date.now() > end) throw new Error('Das Programm zeigt kein Fenster'); await wait(400); } };
  const judge = async (list, where, via) => { const key = list.map(id).join('\n'); if (views.has(key)) return; views.add(key); const png = await desk.shot().catch(() => null); if (png) photos.push({name: where, data: png}); const bare = list.filter(n => n.click && !n.label.trim() && /button|checkbox|radio|menuitem|tab|link/i.test(n.role)); if (bare.length) add('stört', `${one(bare.length, 'Knopf hat', 'Knöpfe haben')} keinen Namen für Vorleser`, where); for (const n of list) if (n.click && n.on && n.label.trim() && !/^(pane|window|group|scrollbar|thumb|list|datagrid|table|outline|textfield|textarea|edit|document)$/i.test(n.role) && !done.has(id(n)) && !queue.some(q => id(q.n) === id(n))) queue.push({n, via}); };
  try {
    now = await open(); if (signal?.aborted) return null; await judge(now, 'Start', []); let fresh = true;
    while (queue.length && ok()) {
      const {n, via} = queue.shift(), name = n.label.trim().replace(/\s+/g, ' ').slice(0, 60); if (done.has(id(n))) continue; done.add(id(n)); if (RISKY.test(name) || LEAVE.test(name)) { risky.add(name); continue; }
      if (!fresh || via.length) now = await open(); let lost = false; for (const step of via) { const at = now.findIndex(x => id(x) === step); if (at < 0) { lost = true; break; } await desk.press(at); await wait(rest); now = await desk.look(); } const at = lost ? -1 : now.findIndex(x => id(x) === id(n)); if (at < 0) { fresh = false; continue; }
      const before = sight(now); log(`Drückt «${name}»`); await desk.press(at).catch(() => {}); clicks++; await wait(rest); if (!await desk.alive()) { add('schlimm', `Das Programm stürzt ab oder schliesst sich nach «${name}»`, via.length ? 'Weiter innen' : 'Start'); fresh = false; continue; }
      let after; try { after = await desk.look(); if (sight(after) === before) { await wait(rest * 2); after = await desk.look(); } } catch (error) { if (signal?.aborted) break; add('schlimm', `Nach «${name}» antwortet das Programm nicht mehr`, 'Start'); log(error.message); fresh = false; continue; }
      if (sight(after) === before) { add('stört', `«${name}» tut nichts Sichtbares`, via.length ? 'Weiter innen' : 'Start'); fresh = !via.length; } else { await judge(after, `Nach «${name}»`, via.length < 2 ? [...via, id(n)] : via); fresh = false; }
    }
  } finally { await desk.stop(); }
  const rank = {schlimm: 0, stört: 1, klein: 2}; return {found: [...found.values()].map(f => ({...f, where: [...f.where]})).sort((a, b) => rank[a.level] - rank[b.level]), photos, clicks, views: views.size, risky: [...risky], rest: queue.length, late: Date.now() >= until};
}

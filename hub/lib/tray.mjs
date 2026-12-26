/** Symbol neben der Uhr: Stand sehen, öffnen, Pause, Not-Stopp. Läuft als eigenes kleines Programm und endet mit RED Loop. */
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {isWin, killTree, powershell} from './windows.mjs';

const WIN = `
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$base = $env:RED_LOOP_TRAY_URL; $head = @{Authorization = "Bearer $env:RED_LOOP_TRAY_KEY"}; $owner = [int]$env:RED_LOOP_PID
function Paint($color) { $b = New-Object Drawing.Bitmap 32,32; $g = [Drawing.Graphics]::FromImage($b); $g.SmoothingMode = 'AntiAlias'; $br = New-Object Drawing.SolidBrush ([Drawing.ColorTranslator]::FromHtml($color)); $g.FillEllipse($br, 1, 1, 30, 30); $f = New-Object Drawing.Font 'Segoe UI', 15, ([Drawing.FontStyle]::Bold), ([Drawing.GraphicsUnit]::Pixel); $s = New-Object Drawing.StringFormat; $s.Alignment = 'Center'; $s.LineAlignment = 'Center'; $g.DrawString('R', $f, [Drawing.Brushes]::White, (New-Object Drawing.RectangleF 0,1,32,32), $s); $g.Dispose(); [Drawing.Icon]::FromHandle($b.GetHicon()) }
$icons = @{ruhe = Paint '#6b6976'; laeuft = Paint '#1c8a5a'; wartet = Paint '#c22645'; pause = Paint '#a86a00'}
function Ask($method, $what, $body) { try { $p = @{Uri = "$base/kurz/$what"; Method = $method; Headers = $head; TimeoutSec = 5; UseBasicParsing = $true}; if ($body) { $p.Body = $body; $p.ContentType = 'application/json' }; $r = Invoke-WebRequest @p; $ms = $r.RawContentStream; $ms.Position = 0; (New-Object IO.StreamReader $ms, ([Text.Encoding]::UTF8)).ReadToEnd() | ConvertFrom-Json } catch { $null } }
$tray = New-Object Windows.Forms.NotifyIcon; $tray.Icon = $icons.ruhe; $tray.Text = 'RED Loop'; $menu = New-Object Windows.Forms.ContextMenuStrip
$state = $menu.Items.Add('RED Loop'); $state.Enabled = $false; [void]$menu.Items.Add('-'); $open = $menu.Items.Add($env:RED_LOOP_T_OPEN); $pause = $menu.Items.Add('Pause'); $stop = $menu.Items.Add($env:RED_LOOP_T_STOP); [void]$menu.Items.Add('-'); $quit = $menu.Items.Add('RED Loop beenden'); $script:paused = $false
function Show { $s = Ask 'GET' 'status' $null; if (-not $s) { return }; $script:paused = $s.pause; $t = [string]$s.text; if ($t.Length -gt 90) { $t = $t.Substring(0, 89) + [char]0x2026 }; $state.Text = $t; $tray.Text = if ($t.Length -gt 60) { $t.Substring(0, 59) + [char]0x2026 } else { $t }; $pause.Text = if ($s.pause) { 'Weiter' } else { 'Pause' }; $tray.Icon = if ($s.pause) { $icons.pause } elseif ($s.warten -gt 0) { $icons.wartet } elseif ($s.laufen -gt 0) { $icons.laeuft } else { $icons.ruhe } }
$go = { Start-Process $base }; $open.add_Click($go); $tray.add_DoubleClick($go)
$pause.add_Click({ $an = if ($script:paused) { 'false' } else { 'true' }; [void](Ask 'POST' 'pause' ('{"an":' + $an + '}')); Show }); $stop.add_Click({ [void](Ask 'POST' 'stopp' '{}'); Show }); $quit.add_Click({ [void](Ask 'POST' 'beenden' '{}'); $tray.Visible = $false; [Windows.Forms.Application]::Exit() })
$tray.ContextMenuStrip = $menu; $tray.Visible = $true; Show
if ($env:RED_LOOP_TRAY_TEST) { [Console]::Out.WriteLine("SYMBOL $($state.Text)"); $tray.Dispose(); exit 0 }
$timer = New-Object Windows.Forms.Timer; $timer.Interval = 5000; $timer.add_Tick({ if (-not (Get-Process -Id $owner -ErrorAction SilentlyContinue)) { $tray.Dispose(); [Windows.Forms.Application]::Exit() } else { Show } }); $timer.Start(); [Windows.Forms.Application]::Run()
`;
const MAC = `
ObjC.import('Cocoa'); ObjC.import('Foundation'); const env = ObjC.deepUnwrap($.NSProcessInfo.processInfo.environment), base = env.RED_LOOP_TRAY_URL, app = $.NSApplication.sharedApplication; app.setActivationPolicy($.NSApplicationActivationPolicyAccessory); let paused = false;
function ask(method, what, body) { const r = $.NSMutableURLRequest.requestWithURL($.NSURL.URLWithString(base + '/kurz/' + what)); r.HTTPMethod = method; r.timeoutInterval = 5; r.setValueForHTTPHeaderField('Bearer ' + env.RED_LOOP_TRAY_KEY, 'Authorization'); if (body) { r.setValueForHTTPHeaderField('application/json', 'Content-Type'); r.HTTPBody = $(body).dataUsingEncoding($.NSUTF8StringEncoding); } const d = $.NSURLConnection.sendSynchronousRequestReturningResponseError(r, null, null); if (!d || !d.length) return null; try { return JSON.parse(ObjC.unwrap($.NSString.alloc.initWithDataEncoding(d, $.NSUTF8StringEncoding))); } catch (e) { return null; } }
const item = $.NSStatusBar.systemStatusBar.statusItemWithLength($.NSVariableStatusItemLength), menu = $.NSMenu.alloc.init; item.button.title = 'R'; let state, pause;
function show() { const s = ask('GET', 'status'); if (!s) return; paused = s.pause; state.title = s.text.slice(0, 90); pause.title = paused ? 'Weiter' : 'Pause'; item.button.title = s.pause ? 'R ❙❙' : s.warten ? 'R ' + s.warten + ' !' : s.laufen ? 'R ' + s.laufen + ' ▸' : 'R'; }
ObjC.registerSubclass({name: 'RedTray', methods: {'oeffnen:': {types: ['void', ['id']], implementation: () => { $.NSWorkspace.sharedWorkspace.openURL($.NSURL.URLWithString(base)); }}, 'pause:': {types: ['void', ['id']], implementation: () => { ask('POST', 'pause', JSON.stringify({an: !paused})); show(); }}, 'stopp:': {types: ['void', ['id']], implementation: () => { ask('POST', 'stopp', '{}'); show(); }}, 'beenden:': {types: ['void', ['id']], implementation: () => { ask('POST', 'beenden', '{}'); app.terminate(null); }}, 'takt:': {types: ['void', ['id']], implementation: () => { if ($.getppid() === 1) app.terminate(null); show(); }}}});
ObjC.bindFunction('getppid', ['int', []]); const target = $.RedTray.alloc.init, add = (title, action) => { const m = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent(title, action, ''); if (action) m.target = target; menu.addItem(m); return m; };
state = add('RED Loop', null); menu.addItem($.NSMenuItem.separatorItem); add('Dashboard öffnen', 'oeffnen:'); pause = add('Pause', 'pause:'); add('Not-Stopp', 'stopp:'); menu.addItem($.NSMenuItem.separatorItem); add('RED Loop beenden', 'beenden:'); item.menu = menu; show();
if (env.RED_LOOP_TRAY_TEST) { const first = ObjC.unwrap(state.title); app.sendActionToFrom('pause:', target, null); console.log('SYMBOL ' + first + ' KLICK ' + paused); }
else { $.NSTimer.scheduledTimerWithTimeIntervalTargetSelectorUserInfoRepeats(5, target, 'takt:', null, true); app.run; }
`;
export function trayCommand() { if (isWin) return powershell(WIN); if (process.platform === 'darwin') return ['/usr/bin/osascript', ['-l', 'JavaScript', '-e', MAC]]; return null; }
/** Der Schlüssel gilt nur, solange RED Loop läuft, und darf nur Stand, Pause und Stopp. */
export function createTray(url, {log = () => {}} = {}) {
  let child = null, wanted = false, falls = 0; const key = randomBytes(32).toString('hex');
  const start = () => { const c = trayCommand(); if (!c || child || !wanted) return; const me = child = spawn(c[0], c[1], {detached: !isWin, stdio: 'ignore', windowsHide: true, env: trayEnv(url, key)}); me.unref(); me.once('error', () => { child = null; }); me.once('exit', () => { if (child === me) child = null; if (wanted && ++falls < 4) setTimeout(start, 10_000).unref(); else if (wanted) log('Das Symbol neben der Uhr startet nicht'); }); };
  return {key, set(on) { wanted = on; falls = 0; if (on) start(); else if (child) { const c = child; child = null; killTree(c, 'SIGTERM', true); } }, stop() { this.set(false); }};
}
export const trayEnv = (url, key) => ({...process.env, RED_LOOP_TRAY_URL: url, RED_LOOP_TRAY_KEY: key, RED_LOOP_PID: String(process.pid), RED_LOOP_T_OPEN: 'Dashboard öffnen', RED_LOOP_T_STOP: 'Not-Stopp'});

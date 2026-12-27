/** Zustand des Rechners: Strom, Spiel im Vordergrund, zu heiss. Danach richtet sich die lokale KI. Unbekanntes hält nie etwas auf. */
import {readFile, readdir} from 'node:fs/promises';
import {run} from './exec.mjs';
import {isWin, powershell} from './windows.mjs';

/** pmset nennt die Quelle in der ersten Zeile, sonst steht dort «Battery Power». */
export const macPower = out => /AC Power/.test(out) ? 'netz' : /Battery Power/.test(out) ? 'akku' : null;
export const macHot = out => { const limit = Number(out.match(/CPU_Speed_Limit\s*=\s*(\d+)/)?.[1] ?? 100), level = Number(out.match(/thermal warning level[^\d\n]*(\d+)/i)?.[1] ?? 0); return limit < 90 || level > 0; };
const WIN = `$b = Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue | Select-Object -First 1
$h = (Get-CimInstance Win32_PerfFormattedData_Counters_ThermalZoneInformation -ErrorAction SilentlyContinue | Measure-Object -Property HighPrecisionTemperature -Maximum).Maximum
Add-Type -Namespace Red -Name Look -MemberDefinition '[System.Runtime.InteropServices.DllImport("shell32.dll")] public static extern int SHQueryUserNotificationState(out int s);'
$s = 0; [void][Red.Look]::SHQueryUserNotificationState([ref]$s)
@{ battery = $(if ($b) { [int]$b.BatteryStatus } else { $null }); heat = $h; screen = $s } | ConvertTo-Json -Compress`;
/** BatteryStatus 1 heisst entladen. Bildschirm-Zustand 3 heisst: ein Spiel läuft im Vollbild. Wärme kommt in Zehntel-Kelvin. */
export const readWin = text => { let j; try { j = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch { return {power: null, game: false, hot: false}; } return {power: j.battery === null ? 'netz' : j.battery === 1 ? 'akku' : 'netz', game: j.screen === 3, hot: typeof j.heat === 'number' && j.heat / 10 - 273 > 90}; };
export async function readMachine() {
  if (isWin) { const [command, args] = powershell(WIN), r = await run(command, args, {timeout: 20_000}); return readWin(r.out); }
  if (process.platform === 'darwin') {
    const [batt, therm, front] = await Promise.all([run('pmset', ['-g', 'batt']), run('pmset', ['-g', 'therm']), run('lsappinfo', ['front'])]), at = front.out.trim(); let game = false;
    if (/^[\w:-]+$/.test(at)) { const app = (await run('lsappinfo', ['info', '-only', 'bundlepath', at])).out.match(/="(\/[^"\n]+\.app)"/)?.[1]; if (app) game = /games/.test((await run('defaults', ['read', `${app}/Contents/Info`, 'LSApplicationCategoryType'])).out); }
    return {power: macPower(batt.out), game, hot: macHot(therm.out)};
  }
  const read = f => readFile(f, 'utf8').then(t => t.trim(), () => ''), root = '/sys/class/power_supply', list = await readdir(root).catch(() => []), types = await Promise.all(list.map(async n => [await read(`${root}/${n}/type`), await read(`${root}/${n}/status`)])), heat = Number(await read('/sys/class/thermal/thermal_zone0/temp')) / 1000;
  return {power: types.some(([t, s]) => t === 'Battery' && s === 'Discharging') ? 'akku' : types.length ? 'netz' : null, game: false, hot: heat > 90};
}
export const machine = {
  async watchMachine() { const now = this.now().getTime(); if (this.machineAt && now - this.machineAt < 60_000) return; this.machineAt = now; const old = this.localPause(); this.machineNow = await (this.readMachine ?? readMachine)().catch(() => null); if (this.localPause() !== old) { this.emit('change'); this.tick(); } },
  /** Warum die lokale KI gerade ruht, oder null. */
  localPause() { const m = this.machineNow, c = this.config.local; if (!m) return null; if (m.hot && c.cool !== false) return 'Ruht, der Rechner ist zu heiss'; if (m.game && c.games !== false) return 'Ruht, du spielst gerade'; if (m.power === 'akku' && c.plugged !== false) return 'Ruht, bis der Rechner am Strom hängt'; return null; },
};

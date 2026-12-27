// Oeffnet RED Loop mit einem Ort aus dem Explorer oder einer Seite aus der Sprungliste. Laeuft mit wscript, darum altes JavaScript.
var shell = new ActiveXObject('WScript.Shell'), files = new ActiveXObject('Scripting.FileSystemObject'), args = WScript.Arguments;
var port = shell.Environment('PROCESS')('RED_LOOP_PORT') || '7878', base = 'http://127.0.0.1:' + port + '/', hash = '';
if (args.length > 1 && args(0) === '/seite' && /^[a-z]+$/.test(args(1))) hash = '#' + args(1);
else if (args.length) hash = '#neu?ordner=' + encodeURIComponent(args(0));
function up() { try { var r = new ActiveXObject('MSXML2.ServerXMLHTTP.6.0'); r.setTimeouts(1000, 1000, 2000, 2000); r.open('GET', base, false); r.send(); return r.status === 200; } catch (e) { return false; } }
if (!up()) {
  shell.CurrentDirectory = files.GetParentFolderName(files.GetParentFolderName(files.GetParentFolderName(WScript.ScriptFullName)));
  try { shell.Run('node hub\\server.mjs', 0, false); } catch (e) { shell.Popup('Node.js fehlt. Bitte den Installer von RED Loop nochmals starten.', 0, 'RED Loop', 48); WScript.Quit(1); }
  for (var i = 0; i < 40 && !up(); i++) WScript.Sleep(500);
}
if (args.length && args(args.length - 1) === '/probe') WScript.Echo(base + hash); else new ActiveXObject('Shell.Application').ShellExecute(base + hash);

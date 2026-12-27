// Lädt RED Loop in derselben Ansicht wie die Mac-App und sagt, ob die Seite steht. Läuft nur auf dem Mac von GitHub.
import AppKit
import WebKit

final class Probe: NSObject, NSApplicationDelegate, WKScriptMessageHandler {
    var window: NSWindow!, web: WKWebView!; let began = Date()
    func applicationDidFinishLaunching(_ note: Notification) {
        let c = WKWebViewConfiguration()
        c.userContentController.add(self, name: "sag")
        c.userContentController.addUserScript(WKUserScript(source: "addEventListener('error', e => webkit.messageHandlers.sag.postMessage('FEHLER ' + e.message + ' ' + (e.filename || e.target?.src || '') + ':' + e.lineno), true); addEventListener('unhandledrejection', e => webkit.messageHandlers.sag.postMessage('FEHLER ' + (e.reason?.stack || e.reason)));", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web = WKWebView(frame: NSRect(x: 0, y: 0, width: 1280, height: 860), configuration: c)
        window = NSWindow(contentRect: web.frame, styleMask: [.titled], backing: .buffered, defer: false); window.contentView = web; window.makeKeyAndOrderFront(nil)
        web.load(URLRequest(url: URL(string: CommandLine.arguments[1])!)); look()
    }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { print(m.body) }
    /// Das Fenster, wie es auf dem Bildschirm steht, ohne die Fenster vom ersten Start davor.
    func photo() {
        guard CommandLine.arguments.count > 2 else { exit(0) }
        web.evaluateJavaScript("localStorage.eingerichtet = '1'; localStorage.rundgang = '1'; document.querySelectorAll('dialog[open]').forEach(d => d.close()); 1") { [self] _, _ in
            DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [self] in
                let p = Process(); p.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture"); p.arguments = ["-x", "-o", "-l\(window.windowNumber)", CommandLine.arguments[2]]
                p.terminationHandler = { _ in exit(0) }; do { try p.run() } catch { print("Kein Bild: \(error)"); exit(0) }
            }
        }
    }
    func look() {
        let late = Date().timeIntervalSince(began) > 60
        web.evaluateJavaScript("[document.querySelector('#link')?.textContent, [...document.querySelectorAll('main, main > *')].filter(x => x.offsetParent).reduce((a, x) => Math.max(a, x.innerText.trim().length), 0), document.querySelector('#robot')?.dataset.why ?? 'da'].join('|')") { [self] said, error in
            let text = said as? String ?? "\(String(describing: error))", parts = text.split(separator: "|", omittingEmptySubsequences: false)
            if parts.first == "Verbunden", parts.count > 1, (Int(parts[1]) ?? 0) > 200 { print("MAC-APP steht nach \(String(format: "%.1f", Date().timeIntervalSince(began))) s: \(text)"); photo(); return }
            if !late { DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { self.look() } } else { print("MAC-APP steht nicht: \(text)"); exit(1) }
        }
        if late { DispatchQueue.main.asyncAfter(deadline: .now() + 5) { print("MAC-APP antwortet nicht, die Seite ist blockiert"); exit(1) } }
    }
}
setvbuf(stdout, nil, _IONBF, 0)
let app = NSApplication.shared, probe = Probe(); app.setActivationPolicy(.regular); app.delegate = probe; app.run()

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
    func look() {
        let late = Date().timeIntervalSince(began) > 60
        web.evaluateJavaScript("[document.querySelector('#link')?.textContent, [...document.querySelectorAll('main, main > *')].filter(x => x.offsetParent).reduce((a, x) => Math.max(a, x.innerText.trim().length), 0), document.querySelector('#robot')?.dataset.why ?? 'da'].join('|')") { [self] said, error in
            let text = said as? String ?? "\(String(describing: error))", parts = text.split(separator: "|", omittingEmptySubsequences: false)
            if parts.first == "Verbunden", parts.count > 1, (Int(parts[1]) ?? 0) > 200 { print("MAC-APP steht nach \(String(format: "%.1f", Date().timeIntervalSince(began))) s: \(text)"); exit(0) }
            if !late { DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { self.look() } } else { print("MAC-APP steht nicht: \(text)"); exit(1) }
        }
        if late { DispatchQueue.main.asyncAfter(deadline: .now() + 5) { print("MAC-APP antwortet nicht, die Seite ist blockiert"); exit(1) } }
    }
}
setvbuf(stdout, nil, _IONBF, 0)
let app = NSApplication.shared, probe = Probe(); app.setActivationPolicy(.regular); app.delegate = probe; app.run()

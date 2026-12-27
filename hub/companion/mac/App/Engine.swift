import AppKit
import SwiftUI
import WebKit
import WidgetKit

/// Startet RED Loop, falls es nicht läuft, und hält das Fenster und das Widget aktuell.
@MainActor final class Engine: ObservableObject {
    @Published var ready = false
    @Published var problem: String?
    @Published var status: HubStatus?
    let web: WKWebView
    private let window = Window()
    private var wanted = ""
    private var link: URL?
    private var clock: Timer?
    private var folder: URL { UserDefaults.standard.string(forKey: "ordner").map { URL(fileURLWithPath: $0) } ?? FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Developer/RED-Loop") }

    init() {
        let c = WKWebViewConfiguration(); c.applicationNameForUserAgent = "RED-Loop-Mac"; web = WKWebView(frame: .zero, configuration: c); web.navigationDelegate = window; web.uiDelegate = window; web.setValue(false, forKey: "drawsBackground")
        window.lost = { [weak self] in Task { @MainActor in self?.ready = false; self?.start() } }
    }
    func start() {
        problem = nil
        Task {
            do {
                if !(await up()) { try await shell("cd \"$1\" && RED_LOOP_QUIET=1 nohup node hub/server.mjs >/dev/null 2>&1 &"); for _ in 0..<60 { if await up() { break }; try await Task.sleep(for: .milliseconds(500)) } }
                guard await up() else { throw HubError("RED Loop startet nicht. Liegt der Ordner noch in \(folder.path)?") }
                let said = try await shell("cd \"$1\" && RED_LOOP_LINK=1 node hub/server.mjs"); guard let line = said.split(separator: "\n").last(where: { $0.hasPrefix("http://127.0.0.1:") }), let url = URL(string: String(line)) else { throw HubError("RED Loop gibt keinen Zugang heraus") }
                link = url; web.load(URLRequest(url: url)); ready = true; if !wanted.isEmpty { try await Task.sleep(for: .seconds(2)); open(wanted); wanted = "" }
            } catch { problem = error.localizedDescription }
        }
        clock?.invalidate(); clock = Timer.scheduledTimer(withTimeInterval: 10, repeats: true) { [weak self] _ in Task { @MainActor in await self?.look() } }; Task { await look() }
    }
    func reload() { if ready { web.reload() } else { start() } }
    func browser() { if let link { NSWorkspace.shared.open(link) } }
    /// Öffnet eine Seite im Fenster, zum Beispiel «neu?ordner=…».
    func open(_ hash: String) {
        guard ready else { wanted = hash; return }
        guard let data = try? JSONEncoder().encode("#\(hash)"), let text = String(data: data, encoding: .utf8) else { return }
        web.evaluateJavaScript("location.hash = \(text)", completionHandler: nil); NSApp.windows.first { $0.identifier?.rawValue.hasPrefix("haupt") == true }?.makeKeyAndOrderFront(nil)
    }
    func look() async {
        guard let new = try? await Local.load().status() else { return }
        guard new != status else { return }
        status = new; NSApp.dockTile.badgeLabel = new.warten > 0 ? "\(new.warten)" : nil
        if let data = try? JSONEncoder().encode(Seen(at: .now, status: new)) { try? data.write(to: Place.seen, options: .atomic) }
        WidgetCenter.shared.reloadAllTimelines()
    }
    private func up() async -> Bool { let port = ProcessInfo.processInfo.environment["RED_LOOP_PORT"] ?? "7878"; guard let url = URL(string: "http://127.0.0.1:\(port)/") else { return false }; return ((try? await URLSession.shared.data(for: URLRequest(url: url, timeoutInterval: 2)))?.1 as? HTTPURLResponse)?.statusCode == 200 }
    /// Über die Anmelde-Shell, damit Node aus Homebrew gefunden wird. Der Ordner kommt als Argument, nie im Text.
    @discardableResult private func shell(_ command: String) async throws -> String {
        let p = Process(), out = Pipe(); p.executableURL = URL(fileURLWithPath: "/bin/zsh"); p.arguments = ["-lc", command, "red-loop", folder.path]; p.standardOutput = out; p.standardError = FileHandle.nullDevice
        return try await withCheckedThrowingContinuation { c in
            DispatchQueue.global().async { do { try p.run(); let data = out.fileHandleForReading.readDataToEndOfFile(); p.waitUntilExit(); c.resume(returning: String(decoding: data, as: UTF8.self)) } catch { c.resume(throwing: error) } }
        }
    }
}
/// Fremde Links gehen in den Browser. Im Fenster bleibt nur RED Loop.
final class Window: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    var lost: () -> Void = {}
    private func ours(_ url: URL?) -> Bool { url?.host == "127.0.0.1" || url?.scheme == "about" || url?.scheme == "blob" }
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler done: @escaping (WKNavigationActionPolicy) -> Void) {
        if a.shouldPerformDownload { return done(.download) }
        if ours(a.request.url) { return done(.allow) }
        if let url = a.request.url, ["https", "http", "mailto"].contains(url.scheme ?? "") { NSWorkspace.shared.open(url) }; done(.cancel)
    }
    func webView(_ w: WKWebView, decidePolicyFor r: WKNavigationResponse, decisionHandler done: @escaping (WKNavigationResponsePolicy) -> Void) { done(r.canShowMIMEType ? .allow : .download) }
    func webView(_ w: WKWebView, navigationAction: WKNavigationAction, didBecome d: WKDownload) { d.delegate = self }
    func webView(_ w: WKWebView, navigationResponse: WKNavigationResponse, didBecome d: WKDownload) { d.delegate = self }
    func download(_ d: WKDownload, decideDestinationUsing r: URLResponse, suggestedFilename name: String, completionHandler done: @escaping (URL?) -> Void) { let p = NSSavePanel(); p.nameFieldStringValue = name; p.begin { done($0 == .OK ? p.url.map { try? FileManager.default.removeItem(at: $0); return $0 } : nil) } }
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? { if let url = a.request.url { NSWorkspace.shared.open(url) }; return nil }
    func webView(_ w: WKWebView, runOpenPanelWith q: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo, completionHandler done: @escaping ([URL]?) -> Void) { let p = NSOpenPanel(); p.allowsMultipleSelection = q.allowsMultipleSelection; p.canChooseDirectories = q.allowsDirectories; p.begin { done($0 == .OK ? p.urls : nil) } }
    func webView(_ w: WKWebView, requestMediaCapturePermissionFor o: WKSecurityOrigin, initiatedByFrame f: WKFrameInfo, type: WKMediaCaptureType, decisionHandler done: @escaping (WKPermissionDecision) -> Void) { done(o.host == "127.0.0.1" ? .grant : .deny) }
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { if (e as NSError).code == NSURLErrorCannotConnectToHost { lost() } }
}
private struct Web: NSViewRepresentable { let view: WKWebView; func makeNSView(context: Context) -> WKWebView { view }; func updateNSView(_ v: WKWebView, context: Context) {} }
struct Page: View {
    @EnvironmentObject var engine: Engine
    var body: some View {
        if engine.ready { Web(view: engine.web).ignoresSafeArea(edges: .bottom) } else if let p = engine.problem { ContentUnavailableView { Label("Nicht gestartet", systemImage: "exclamationmark.triangle") } description: { Text(p) } actions: { Button("Nochmals versuchen") { engine.start() } } } else { VStack(spacing: 12) { ProgressView(); Text("RED Loop startet").foregroundStyle(.secondary) }.frame(maxWidth: .infinity, maxHeight: .infinity) }
    }
}

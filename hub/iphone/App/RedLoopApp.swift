import SwiftUI
import WebKit
import WidgetKit

@main
struct RedLoopApp: App {
    var body: some Scene {
        WindowGroup { Start() }
    }
}

struct Start: View {
    @State private var verbindung = Verbindung.lade()

    var body: some View {
        if let verbindung {
            TabView {
                StandSeite(loop: RedLoop(verbindung: verbindung)) { Verbindung.loesche(); self.verbindung = nil; WidgetCenter.shared.reloadAllTimelines() }
                    .tabItem { Label("Stand", systemImage: "gauge.with.dots.needle.33percent") }
                Webseite(adresse: verbindung.adresse).ignoresSafeArea(.container, edges: .bottom)
                    .tabItem { Label("Alles", systemImage: "square.grid.2x2") }
            }
            .tint(Color.red)
        } else {
            Verbinden { verbindung = $0; WidgetCenter.shared.reloadAllTimelines() }
        }
    }
}

struct Verbinden: View {
    let fertig: (Verbindung) -> Void
    @State private var adresse = ""
    @State private var schluessel = ""
    @State private var problem: String?
    @State private var prueft = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("macbook.beispiel.ts.net", text: $adresse)
                        .textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                    SecureField("Schlüssel", text: $schluessel)
                } header: { Text("Dein Mac") } footer: {
                    Text("Beides steht in RED Loop unter Einstellungen, «Siri, Kurzbefehle und Widget». Tailscale muss auf beiden Geräten laufen.")
                }
                if let problem { Text(problem).foregroundStyle(.red) }
                Button(prueft ? "Wird geprüft" : "Verbinden") { Task { await verbinde() } }.disabled(prueft)
            }
            .navigationTitle("RED Loop")
        }
    }

    private func verbinde() async {
        prueft = true
        defer { prueft = false }
        do {
            let neu = try Verbindung.pruefe(adresse: adresse, schluessel: schluessel)
            _ = try await RedLoop(verbindung: neu).stand()
            try neu.sichere()
            fertig(neu)
        } catch { problem = error.localizedDescription }
    }
}

struct StandSeite: View {
    let loop: RedLoop
    let trennen: () -> Void
    @Environment(\.scenePhase) private var phase
    @State private var stand: Stand?
    @State private var problem: String?
    @State private var meldung: String?
    @State private var text = ""
    @State private var projekt = ""
    @State private var sendet = false
    @State private var fragt = false

    var body: some View {
        NavigationStack {
            List {
                if let problem { Label(problem, systemImage: "exclamationmark.triangle").foregroundStyle(.red) }
                Section("Neuer Auftrag") {
                    TextField("Was soll gebaut werden?", text: $text, axis: .vertical).lineLimit(2...8)
                    if let projekte = stand?.projekte, projekte.count > 1 {
                        Picker("Projekt", selection: $projekt) {
                            Text("Aus dem Text").tag("")
                            ForEach(projekte, id: \.self) { Text($0.name).tag($0.name) }
                        }
                    }
                    Button(sendet ? "Wird gesendet" : "Senden") { Task { await sende() } }
                        .disabled(sendet || text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    if let meldung { Text(meldung).font(.subheadline).foregroundStyle(.secondary) }
                }
                if let stand {
                    Section("Jetzt") {
                        Text(stand.text)
                        ForEach(stand.auftraege) { a in
                            VStack(alignment: .leading, spacing: 4) {
                                Text(a.titel).fontWeight(.semibold)
                                Text("\(a.projekt), \(a.status)").font(.subheadline).foregroundStyle(.secondary)
                                if a.status == "Läuft" { ProgressView(value: Double(a.prozent), total: 100) }
                            }
                        }
                        Button(stand.pause ? "Fortsetzen" : "Alles pausieren") { Task { await halte(!stand.pause) } }
                    }
                    Section("Projekte") {
                        ForEach(stand.projekte, id: \.self) { p in
                            LabeledContent(p.name, value: p.tests.map { "Tests \($0)" } ?? "Nicht getestet")
                        }
                    }
                }
                Section { Button("Mac trennen", role: .destructive) { fragt = true } }
            }
            .navigationTitle("RED Loop")
            .refreshable { await lade() }
            .confirmationDialog("Verbindung zum Mac löschen?", isPresented: $fragt, titleVisibility: .visible) { Button("Trennen", role: .destructive, action: trennen) }
        }
        .task(id: phase) {
            // Nur solange die App offen ist.
            while phase == .active, !Task.isCancelled { await lade(); try? await Task.sleep(for: .seconds(10)) }
        }
    }

    private func lade() async {
        do { stand = try await loop.stand(); problem = nil } catch { if !Task.isCancelled { problem = error.localizedDescription } }
    }

    private func sende() async {
        sendet = true
        defer { sendet = false }
        do {
            meldung = try await loop.auftrag(text, projekt: projekt)
            text = ""
            await lade()
            WidgetCenter.shared.reloadAllTimelines()
        } catch { meldung = error.localizedDescription }
    }

    private func halte(_ an: Bool) async {
        do { meldung = try await loop.pause(an) } catch { meldung = error.localizedDescription }
        await lade()
    }
}

/// Das ganze RED Loop. Fremde Seiten öffnet Safari.
struct Webseite: UIViewRepresentable {
    let adresse: String

    func makeCoordinator() -> Waechter { Waechter(host: URL(string: adresse)?.host) }

    func makeUIView(context: Context) -> WKWebView {
        let ansicht = WKWebView()
        ansicht.navigationDelegate = context.coordinator
        ansicht.allowsBackForwardNavigationGestures = true
        if let url = URL(string: adresse) { ansicht.load(URLRequest(url: url)) }
        return ansicht
    }

    func updateUIView(_ ansicht: WKWebView, context: Context) {}

    final class Waechter: NSObject, WKNavigationDelegate {
        let host: String?
        init(host: String?) { self.host = host }

        func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = navigationAction.request.url, url.host != host, ["http", "https"].contains(url.scheme ?? "") else { return decisionHandler(.allow) }
            UIApplication.shared.open(url)
            decisionHandler(.cancel)
        }
    }
}

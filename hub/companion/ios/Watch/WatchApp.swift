import SwiftUI
import WatchConnectivity

@main struct RedLoopWatchApp: App { @StateObject private var link = Link(); var body: some Scene { WindowGroup { Stand().environmentObject(link) } } }

@MainActor final class Link: NSObject, ObservableObject, WCSessionDelegate {
    @Published var status: HubStatus?
    @Published var problem: String?
    @Published var busy = false
    override init() {
        super.init()
        #if DEBUG
        if ProcessInfo.processInfo.environment["RED_DEMO"] != nil { status = .sample; return }
        #endif
        WCSession.default.delegate = self; WCSession.default.activate()
    }
    func ask(_ what: String, on: Bool = true) {
        guard WCSession.default.activationState == .activated else { return }
        guard WCSession.default.isReachable else { problem = "Das iPhone ist nicht in der Nähe"; return }
        busy = true
        WCSession.default.sendMessage(["was": what, "an": on]) { answer in
            let new = (answer["stand"] as? Data).flatMap { try? JSONDecoder().decode(HubStatus.self, from: $0) }, bad = answer["fehler"] as? String
            Task { @MainActor in self.busy = false; self.problem = bad; if let new { self.status = new } }
        } errorHandler: { _ in Task { @MainActor in self.busy = false; self.problem = "Das iPhone antwortet nicht" } }
    }
    nonisolated func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) { Task { @MainActor in self.ask("stand") } }
}
struct Stand: View {
    @EnvironmentObject var link: Link
    @Environment(\.scenePhase) private var phase
    @State private var asking = false
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                if let s = link.status {
                    Label(s.short, systemImage: s.symbol).font(.headline).foregroundStyle(s.tint)
                    if let o = s.auftraege.first { Text(o.titel).font(.body); if o.prozent > 0 && o.prozent < 100 { ProgressView(value: Double(o.prozent), total: 100).tint(.red1) } }
                    Button(s.pause ? "Weiter" : "Pause", systemImage: s.pause ? "play.fill" : "pause.fill") { link.ask("pause", on: !s.pause) }.disabled(link.busy)
                    Button("Not-Stopp", systemImage: "stop.fill", role: .destructive) { asking = true }.disabled(link.busy)
                } else if link.problem == nil { ProgressView().frame(maxWidth: .infinity) }
                if let p = link.problem { Text(p).font(.footnote).foregroundStyle(.secondary); Button("Nochmals") { link.ask("stand") } }
            }
        }
        .navigationTitle("RED Loop").onChange(of: phase) { _, new in if new == .active { link.ask("stand") } }
        .confirmationDialog("Sofort alles anhalten?", isPresented: $asking) { Button("Anhalten", role: .destructive) { link.ask("stopp") } }
    }
}

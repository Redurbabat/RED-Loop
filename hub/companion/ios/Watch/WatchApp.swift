import SwiftUI
import WatchConnectivity
import WidgetKit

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
            Task { @MainActor in self.busy = false; self.problem = bad; if let new { self.keep(new) } }
        } errorHandler: { _ in Task { @MainActor in self.busy = false; self.problem = "Das iPhone antwortet nicht" } }
    }
    private func keep(_ s: HubStatus) { status = s; Memory.seen = .init(at: .now, status: s); WidgetCenter.shared.reloadAllTimelines() }
    nonisolated func session(_ session: WCSession, didReceiveApplicationContext context: [String: Any]) {
        guard let new = (context["stand"] as? Data).flatMap({ try? JSONDecoder().decode(HubStatus.self, from: $0) }) else { return }
        Task { @MainActor in self.keep(new) }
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
                    Button { link.ask("pause", on: !s.pause) } label: { Label(s.pause ? "Weiter" : "Pause", systemImage: s.pause ? "play.fill" : "pause.fill").frame(maxWidth: .infinity) }.disabled(link.busy)
                    Button(role: .destructive) { asking = true } label: { Label("Not-Stopp", systemImage: "stop.fill").frame(maxWidth: .infinity) }.disabled(link.busy)
                } else if link.problem == nil { ProgressView().frame(maxWidth: .infinity) }
                if let p = link.problem { Text(p).font(.footnote).foregroundStyle(.secondary); Button("Nochmals") { link.ask("stand") } }
            }
        }
        .navigationTitle("RED Loop").onChange(of: phase) { _, new in if new == .active { link.ask("stand") } }
        .confirmationDialog("Sofort alles anhalten?", isPresented: $asking) { Button("Anhalten", role: .destructive) { link.ask("stopp") } }
    }
}

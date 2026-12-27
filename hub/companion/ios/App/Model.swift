import ActivityKit
import LocalAuthentication
import SwiftUI
import UIKit
import WidgetKit

@MainActor final class Model: ObservableObject {
    @Published var access = Access.load()
    @Published var status: HubStatus?
    @Published var problem: String?
    @Published var note: String?
    @Published var live = !Activity<LiveAttributes>.activities.isEmpty
    @Published var busy = false
    @Published var seen: Date?
    @Published var waiting = Memory.waiting
    private let watch = WatchLink()
    private var tokens: Task<Void, Never>?

    #if DEBUG
    /// Beispieldaten für Bilder im Simulator.
    let demo = ProcessInfo.processInfo.environment["RED_DEMO"] != nil
    let demoOrder = ProcessInfo.processInfo.environment["RED_DEMO"] == "auftrag" ? "2" : nil
    #else
    let demo = false
    let demoOrder: String? = nil
    #endif

    init() {
        if demo { access = Access(address: "https://demo.invalid", key: ""); status = .sample } else if access != nil, let old = Memory.seen { status = old.status; seen = old.at }
        watch.start()
        if let running = Activity<LiveAttributes>.activities.first { follow(running) }
    }
    var hub: Hub? { access.map(Hub.init) }

    func connect(address: String, key: String) async {
        do {
            let next = try Access.clean(address: address, key: key)
            status = try await Hub(access: next).status(); try next.save(); access = next; problem = nil
            WidgetCenter.shared.reloadAllTimelines()
        } catch { problem = error.localizedDescription }
    }
    func forget() async { await endLive(); Access.remove(); access = nil; status = nil; problem = nil; seen = nil; waiting = []; Memory.seen = nil; Memory.waiting = []; WidgetCenter.shared.reloadAllTimelines() }

    func refresh() async {
        guard let hub, !demo else { return }
        do {
            var new = try await hub.status(); problem = nil
            if !waiting.isEmpty { await sendWaiting(hub); new = (try? await hub.status()) ?? new }
            seen = .now; Memory.seen = .init(at: .now, status: new); watch.tell(new)
            if new != status { status = new; WidgetCenter.shared.reloadAllTimelines() }
            for a in Activity<LiveAttributes>.activities { await a.update(ActivityContent(state: .init(new), staleDate: .now + 3600)) }
        } catch { problem = error.localizedDescription }
    }
    func act(_ work: @escaping (Hub) async throws -> String?) async {
        guard let hub, !busy else { return }
        busy = true; defer { busy = false }
        do { note = try await work(hub); await refresh() } catch { problem = error.localizedDescription }
    }

    /// Ohne Netz bleibt der Auftrag hier und geht später von selbst los.
    func order(_ text: String, project: String) async -> Bool {
        guard let hub, !busy else { return false }
        busy = true; defer { busy = false }
        do { note = try await hub.order(text, project: project); await refresh(); return true }
        catch HubError.offline { waiting.append(.init(text: text, project: project)); Memory.waiting = waiting; note = "Kein Netz. Der Auftrag geht los, sobald RED Loop erreichbar ist."; return true }
        catch { problem = error.localizedDescription; return false }
    }
    func drop(_ w: Memory.Waiting) { waiting.removeAll { $0.id == w.id }; Memory.waiting = waiting }
    private func sendWaiting(_ hub: Hub) async {
        for w in waiting {
            do { _ = try await hub.order(w.text, project: w.project); drop(w) }
            catch HubError.offline { return }
            catch { note = "«\(w.text.prefix(40))» wurde nicht angenommen: \(error.localizedDescription)"; return }
        }
    }
    /// Vor dem Freigeben kommt Face ID, Touch ID oder der Code des Geräts.
    func approve(_ d: OrderDetail) async -> Bool {
        guard let hub, !busy else { return false }
        busy = true; defer { busy = false }
        do {
            guard try await LAContext().evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "«\(d.titel)» freigeben") else { return false }
            note = try await hub.decide("freigeben", d.id, state: d.stand); await refresh(); return true
        } catch let e as LAError { if e.code != .userCancel && e.code != .systemCancel && e.code != .appCancel { problem = "Ohne Face ID oder Code geht das Freigeben nicht" }; return false } catch { problem = error.localizedDescription; return false }
    }

    // Live-Anzeige
    func startLive() async {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { problem = "Live-Aktivitäten sind für RED Loop ausgeschaltet. Das änderst du in den iPhone-Einstellungen"; return }
        do {
            let a = try Activity.request(attributes: LiveAttributes(), content: ActivityContent(state: .init(status ?? .sample), staleDate: .now + 3600), pushType: .token)
            live = true; follow(a)
        } catch { problem = "Die Live-Anzeige geht gerade nicht: \(error.localizedDescription)" }
    }
    private func follow(_ activity: Activity<LiveAttributes>) {
        tokens?.cancel()
        tokens = Task { [weak self] in
            for await data in activity.pushTokenUpdates {
                guard let self, let hub = self.hub else { return }
                let ready = (try? await hub.live(token: data.map { String(format: "%02x", $0) }.joined(), device: UIDevice.current.name)) ?? false
                self.note = ready ? "Die Live-Anzeige erneuert sich von selbst." : "Die Live-Anzeige erneuert sich nur, wenn du die App öffnest. Für mehr braucht RED Loop einen Push-Schlüssel."
            }
        }
    }
    func endLive() async {
        for a in Activity<LiveAttributes>.activities {
            if let t = a.pushToken, let hub { try? await hub.liveEnd(token: t.map { String(format: "%02x", $0) }.joined()) }
            await a.end(nil, dismissalPolicy: .immediate)
        }
        tokens?.cancel(); live = false
    }
}

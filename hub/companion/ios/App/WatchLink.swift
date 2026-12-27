import WatchConnectivity

/// Die Watch hat keinen eigenen Schlüssel. Sie fragt das iPhone, und das fragt RED Loop.
final class WatchLink: NSObject, WCSessionDelegate {
    func start() { guard WCSession.isSupported() else { return }; WCSession.default.delegate = self; WCSession.default.activate() }
    func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {}
    func sessionDidBecomeInactive(_ session: WCSession) {}
    func sessionDidDeactivate(_ session: WCSession) { session.activate() }
    /// Hält die Anzeige auf dem Zifferblatt frisch.
    func tell(_ s: HubStatus) {
        guard WCSession.isSupported(), WCSession.default.activationState == .activated, WCSession.default.isPaired, WCSession.default.isWatchAppInstalled, let data = try? JSONEncoder().encode(s) else { return }
        try? WCSession.default.updateApplicationContext(["stand": data])
    }
    func session(_ session: WCSession, didReceiveMessage message: [String: Any], replyHandler: @escaping ([String: Any]) -> Void) {
        let what = message["was"] as? String ?? "stand", on = message["an"] as? Bool ?? true
        Task {
            do {
                guard let access = Access.load() else { throw HubError.text("Bitte zuerst auf dem iPhone verbinden") }
                let hub = Hub(access: access)
                if what == "pause" { try await hub.pause(on) } else if what == "stopp" { _ = try await hub.stop() }
                replyHandler(["stand": try JSONEncoder().encode(try await hub.status())])
            } catch { replyHandler(["fehler": error.localizedDescription]) }
        }
    }
}

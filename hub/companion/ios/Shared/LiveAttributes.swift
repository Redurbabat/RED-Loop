#if os(iOS)
import ActivityKit

/// Was auf dem Sperrbildschirm steht. Die Namen müssen zu hub/lib/live.mjs passen.
struct LiveAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var titel: String
        var projekt: String
        var prozent: Int
        var laufen: Int
        var warten: Int
        var pause: Bool
    }
}
extension LiveAttributes.ContentState {
    init(_ s: HubStatus) {
        let first = s.auftraege.first
        self.init(titel: s.pause ? "Pause" : first?.titel ?? "Nichts zu tun", projekt: first?.projekt ?? "", prozent: first?.prozent ?? 0, laufen: s.laufen, warten: s.warten, pause: s.pause)
    }
}
#endif

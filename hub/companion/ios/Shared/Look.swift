import SwiftUI

extension Color {
    static let red1 = Color(red: 0.76, green: 0.13, blue: 0.27)
    static let good = Color(red: 0.20, green: 0.66, blue: 0.47)
}
extension HubStatus {
    var short: String { pause ? "Pause" : warten > 0 ? "\(warten) \(warten == 1 ? "wartet" : "warten") auf dich" : laufen > 0 ? "\(laufen) \(laufen == 1 ? "läuft" : "laufen")" : fehler > 0 ? "\(fehler) mit Fehler" : "Alles ruhig" }
    var symbol: String { pause ? "pause.circle.fill" : warten > 0 ? "hand.raised.circle.fill" : laufen > 0 ? "play.circle.fill" : fehler > 0 ? "exclamationmark.circle.fill" : "checkmark.circle.fill" }
    var tint: Color { pause ? .orange : warten > 0 || fehler > 0 ? .red1 : .good }
}

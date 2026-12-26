import SwiftUI

extension Color {
    #if os(watchOS)
    static let red1 = Color(red: 1.0, green: 0.42, blue: 0.52)
    #else
    /// Im Dunkeln heller, sonst wäre rote Schrift schlecht lesbar.
    static let red1 = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 1.0, green: 0.42, blue: 0.52, alpha: 1) : UIColor(red: 0.72, green: 0.12, blue: 0.25, alpha: 1) })
    #endif
    static let good = Color(red: 0.20, green: 0.66, blue: 0.47)
}
extension HubStatus {
    var short: String { pause ? "Pause" : warten > 0 ? "\(warten) \(warten == 1 ? "wartet" : "warten") auf dich" : laufen > 0 ? "\(laufen) \(laufen == 1 ? "läuft" : "laufen")" : fehler > 0 ? "\(fehler) mit Fehler" : "Alles ruhig" }
    var symbol: String { pause ? "pause.circle.fill" : warten > 0 ? "hand.raised.circle.fill" : laufen > 0 ? "play.circle.fill" : fehler > 0 ? "exclamationmark.circle.fill" : "checkmark.circle.fill" }
    var tint: Color { pause ? .orange : warten > 0 || fehler > 0 ? .red1 : .good }
}

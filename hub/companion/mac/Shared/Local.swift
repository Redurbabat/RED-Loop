import Foundation

struct HubStatus: Codable, Equatable {
    struct Order: Codable, Equatable, Identifiable { var id: String; var titel: String; var projekt: String; var status: String; var prozent: Int; var art: String? }
    struct Project: Codable, Equatable { var name: String }
    var text: String
    var pause: Bool
    var laufen: Int, warten: Int, fehler: Int
    var auftraege: [Order]
    var projekte: [Project]
    var short: String { pause ? "Pause" : warten > 0 ? "\(warten) \(warten == 1 ? "wartet" : "warten") auf dich" : laufen > 0 ? "\(laufen) \(laufen == 1 ? "läuft" : "laufen")" : fehler > 0 ? "\(fehler) mit Fehler" : "Alles ruhig" }
    var symbol: String { pause ? "pause.circle.fill" : warten > 0 ? "hand.raised.circle.fill" : laufen > 0 ? "play.circle.fill" : fehler > 0 ? "exclamationmark.circle.fill" : "checkmark.circle.fill" }
    var percent: Int { auftraege.first { $0.art == "laeuft" }?.prozent ?? 0 }
    static let sample = HubStatus(text: "Ein Auftrag läuft: Kalender bauen.", pause: false, laufen: 1, warten: 1, fehler: 0, auftraege: [Order(id: "1", titel: "Kalender bauen", projekt: "Redion", status: "Läuft", prozent: 60, art: "laeuft")], projekte: [Project(name: "Redion")])
}
struct HubError: LocalizedError { var text: String; init(_ text: String) { self.text = text }; var errorDescription: String? { text } }

/// Der Ordner von RED Loop. Das Widget sitzt in einem Käfig und sieht dort nur die eine Datei mit dem Stand.
enum Place {
    static let home = URL(fileURLWithPath: getpwuid(getuid()).map { String(cString: $0.pointee.pw_dir) } ?? NSHomeDirectory()).appendingPathComponent(".red-loop")
    static let seen = home.appendingPathComponent("widget.json")
}
struct Seen: Codable { var at: Date; var status: HubStatus }

/// Spricht nur mit RED Loop auf diesem Mac. Der Schlüssel gilt, solange RED Loop läuft, und darf Stand, Auftrag, Pause und Stopp.
struct Local: Codable {
    var url: URL
    var key: String
    static func load() throws -> Local {
        guard let data = try? Data(contentsOf: Place.home.appendingPathComponent("lokal.json")), let l = try? JSONDecoder().decode(Local.self, from: data), l.url.host == "127.0.0.1" else { throw HubError("RED Loop läuft nicht") }
        return l
    }
    private struct Answer: Codable { var text: String }
    private struct Problem: Codable { var error: String }
    private func send(_ path: String, _ body: [String: Any]? = nil) async throws -> Data {
        var r = URLRequest(url: url.appendingPathComponent("kurz/\(path)"), timeoutInterval: 20); r.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
        if let body { r.httpMethod = "POST"; r.setValue("application/json", forHTTPHeaderField: "Content-Type"); r.httpBody = try JSONSerialization.data(withJSONObject: body) }
        guard let (data, answer) = try? await URLSession.shared.data(for: r), let code = (answer as? HTTPURLResponse)?.statusCode else { throw HubError("RED Loop läuft nicht") }
        guard code == 200 else { throw HubError((try? JSONDecoder().decode(Problem.self, from: data).error) ?? "RED Loop antwortet mit \(code)") }
        return data
    }
    func status() async throws -> HubStatus { try JSONDecoder().decode(HubStatus.self, from: try await send("status")) }
    func order(_ text: String, project: String) async throws -> String { try JSONDecoder().decode(Answer.self, from: try await send("auftrag", ["text": text, "projekt": project])).text }
    func pause(_ on: Bool) async throws -> String { try JSONDecoder().decode(Answer.self, from: try await send("pause", ["an": on])).text }
    func stop() async throws -> String { try JSONDecoder().decode(Answer.self, from: try await send("stopp", [:])).text }
}

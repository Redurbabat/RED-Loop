import Foundation
import Security

/// Zugang zu RED Loop. Adresse und Schlüssel liegen im Schlüsselbund, gemeinsam für App, Widget und Teilen.
struct Access: Codable, Equatable {
    var address: String
    var key: String

    static let group = "group.com.bbtred.redloop.hub"
    private static var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "RED Loop", kSecAttrAccount as String: "zugang", kSecAttrAccessGroup as String: group]
    }
    static func load() -> Access? {
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query.merging([kSecReturnData as String: true]) { $1 } as CFDictionary, &item)
        guard status == errSecSuccess, let data = item as? Data else { return nil }
        return try? JSONDecoder().decode(Access.self, from: data)
    }
    func save() throws {
        SecItemDelete(Access.query as CFDictionary)
        let data = try JSONEncoder().encode(self)
        let status = SecItemAdd(Access.query.merging([kSecValueData as String: data, kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]) { $1 } as CFDictionary, nil)
        guard status == errSecSuccess else { throw HubError.text("Der Schlüsselbund nimmt den Zugang nicht an") }
    }
    static func remove() { SecItemDelete(query as CFDictionary) }

    /// Nur https. Der Schlüssel darf nie offen durchs Netz.
    static func clean(address: String, key: String) throws -> Access {
        var text = address.trimmingCharacters(in: .whitespacesAndNewlines)
        if !text.contains("://") { text = "https://" + text }
        guard let url = URL(string: text), url.scheme == "https", let host = url.host, !host.isEmpty else { throw HubError.text("Bitte die private Adresse eingeben, zum Beispiel macbook.beispiel.ts.net") }
        let clean = key.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "Bearer ", with: "")
        guard clean.count >= 32 else { throw HubError.text("Der Schlüssel ist zu kurz. Er steht in RED Loop unter Einstellungen, Siri und Kurzbefehle") }
        return Access(address: "https://\(host)\(url.port.map { ":\($0)" } ?? "")", key: clean)
    }
}

enum HubError: LocalizedError {
    case text(String), offline
    var errorDescription: String? { switch self { case .text(let t): t; case .offline: "RED Loop ist nicht erreichbar. Läuft der Rechner, und ist das private Netz an?" } }
}

struct HubStatus: Codable, Equatable {
    struct Order: Codable, Equatable, Identifiable { var id: String; var titel: String; var projekt: String; var status: String; var prozent: Int; var art: String? }
    struct Project: Codable, Equatable { var name: String; var tests: String? }
    var text: String
    var pause: Bool
    var laufen: Int
    var warten: Int
    var fehler: Int
    var schlange: Int
    var kontingent: Int?
    var auftraege: [Order]
    var projekte: [Project]
    /// Der Besitzer hat das Freigeben vom Handy erlaubt.
    var darf: Bool?

    static let sample = HubStatus(text: "Ein Auftrag läuft: Kalender bauen.", pause: false, laufen: 1, warten: 1, fehler: 0, schlange: 2, kontingent: 42, auftraege: [Order(id: "1", titel: "Kalender bauen", projekt: "Redion", status: "Läuft", prozent: 60, art: "laeuft"), Order(id: "2", titel: "Suche findet Umlaute", projekt: "Redion", status: "Freigabe nötig", prozent: 100, art: "freigabe")], projekte: [Project(name: "Redion", tests: "grün")], darf: true)
}
struct OrderDetail: Codable, Equatable {
    struct Line: Codable, Equatable { var art: String; var text: String }
    struct File: Codable, Equatable, Identifiable { var name: String; var was: String; var plus: Int; var minus: Int; var zeilen: [Line]; var gekuerzt: Bool; var id: String { name } }
    var id: String, titel: String, projekt: String, status: String, text: String
    var prozent: Int
    var bericht: String, einfach: String, tests: String
    var fragen: [String]
    var fehler: String, stand: String
    var laeuft: Bool, freigeben: Bool, aendern: Bool, antworten: Bool
    var dateien: [File]
    var mehr: Int

    static let sample = OrderDetail(id: "2", titel: "Suche findet Umlaute", projekt: "Redion", status: "Freigabe nötig", text: "Die Suche soll «Zurich» finden, wenn «Zürich» gemeint ist.", prozent: 100, bericht: "Vor dem Vergleich werden Akzente entfernt. Ein Test prüft acht Schreibweisen.", einfach: "", tests: "Tests bestanden", fragen: [], fehler: "", stand: "abc", laeuft: false, freigeben: true, aendern: true, antworten: false, dateien: [File(name: "src/suche.ts", was: "geändert", plus: 3, minus: 1, zeilen: [Line(art: "@", text: "Ab Zeile 12  function finde(text)"), Line(art: " ", text: "  const alle = notizen.lesen();"), Line(art: "-", text: "  return alle.filter(n => n.titel.includes(text));"), Line(art: "+", text: "  const ohne = (s: string) => s.normalize(\"NFD\").replace(/\\p{M}/gu, \"\").toLowerCase();"), Line(art: "+", text: "  const gesucht = ohne(text);"), Line(art: "+", text: "  return alle.filter(n => ohne(n.titel).includes(gesucht));"), Line(art: " ", text: "}")], gekuerzt: false)], mehr: 0)
}
/// Letzter Stand und Aufträge, die ohne Netz entstanden sind.
enum Memory {
    struct Seen: Codable { var at: Date; var status: HubStatus }
    struct Waiting: Codable, Equatable, Identifiable { var id = UUID(); var text: String; var project: String }
    private static let store = UserDefaults(suiteName: Access.group) ?? .standard
    static var seen: Seen? {
        get { store.data(forKey: "stand").flatMap { try? JSONDecoder().decode(Seen.self, from: $0) } }
        set { store.set(newValue.flatMap { try? JSONEncoder().encode($0) }, forKey: "stand") }
    }
    static var waiting: [Waiting] {
        get { store.data(forKey: "wartend").flatMap { try? JSONDecoder().decode([Waiting].self, from: $0) } ?? [] }
        set { store.set(try? JSONEncoder().encode(newValue), forKey: "wartend") }
    }
    /// Der Fokus hat pausiert. Nur dann darf er danach auch weiterlaufen lassen.
    static var pausedByFocus: Bool { get { store.bool(forKey: "fokus") } set { store.set(newValue, forKey: "fokus") } }
}

struct Hub {
    let access: Access

    private func send(_ path: String, _ method: String, query: [URLQueryItem] = [], body: Data? = nil, type: String = "application/json") async throws -> Data {
        guard var parts = URLComponents(string: access.address + "/kurz/" + path) else { throw HubError.text("Die Adresse stimmt nicht") }
        if !query.isEmpty { parts.queryItems = query }
        guard let url = parts.url else { throw HubError.text("Die Adresse stimmt nicht") }
        var request = URLRequest(url: url, timeoutInterval: body.map { $0.count > 100_000 } == true ? 60 : 12)
        request.httpMethod = method
        request.setValue("Bearer \(access.key)", forHTTPHeaderField: "Authorization")
        if let body { request.httpBody = body; request.setValue(type, forHTTPHeaderField: "Content-Type") }
        let data: Data, response: URLResponse
        do { (data, response) = try await URLSession.shared.data(for: request) }
        catch { throw HubError.offline }
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        if code == 401 { throw HubError.text("Der Schlüssel stimmt nicht mehr") }
        guard code == 200 else {
            struct Problem: Decodable { var error: String }
            throw HubError.text((try? JSONDecoder().decode(Problem.self, from: data))?.error ?? "RED Loop antwortet mit \(code)")
        }
        return data
    }
    private struct Answer: Decodable { var text: String }
    private func json(_ value: [String: Any]) throws -> Data { try JSONSerialization.data(withJSONObject: value) }

    func status() async throws -> HubStatus { try JSONDecoder().decode(HubStatus.self, from: try await send("status", "GET")) }
    func order(_ text: String, project: String) async throws -> String { try JSONDecoder().decode(Answer.self, from: try await send("auftrag", "POST", body: json(["text": text, "projekt": project]))).text }
    func share(_ image: Data, text: String, project: String) async throws -> String { try JSONDecoder().decode(Answer.self, from: try await send("bild", "POST", query: [URLQueryItem(name: "text", value: text), URLQueryItem(name: "projekt", value: project)], body: image, type: "application/octet-stream")).text }
    func detail(_ id: String) async throws -> OrderDetail { try JSONDecoder().decode(OrderDetail.self, from: try await send("auftrag", "GET", query: [URLQueryItem(name: "id", value: id)])) }
    /// `what`: freigeben, verwerfen, aendern, antworten oder anhalten.
    func decide(_ what: String, _ id: String, state: String = "", text: String = "") async throws -> String { try JSONDecoder().decode(Answer.self, from: try await send(what, "POST", body: json(["id": id, "stand": state, "text": text]))).text }
    func pause(_ on: Bool) async throws { _ = try await send("pause", "POST", body: json(["an": on])) }
    func stop() async throws -> String { try JSONDecoder().decode(Answer.self, from: try await send("stopp", "POST", body: json([:]))).text }
    /// Meldet die Live-Anzeige an. `true`: RED Loop kann sie über Apple selbst erneuern.
    func live(token: String, device: String) async throws -> Bool {
        struct Ready: Decodable { var bereit: Bool }
        return try JSONDecoder().decode(Ready.self, from: try await send("live", "POST", body: json(["schein": token, "geraet": device]))).bereit
    }
    func liveEnd(token: String) async throws { _ = try await send("live", "POST", body: json(["schein": token, "aus": true])) }
}

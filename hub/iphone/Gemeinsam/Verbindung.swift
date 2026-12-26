import Foundation
import Security

/// Adresse und Schlüssel liegen im Schlüsselbund, gemeinsam für App, Widget und Siri.
struct Verbindung: Codable, Equatable {
    var adresse: String
    var schluessel: String

    private static let suche: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "ch.red-loop.verbindung",
        kSecAttrAccount as String: "red-loop",
    ]

    static func lade() -> Verbindung? {
        var frage = suche
        frage[kSecReturnData as String] = true
        var fund: CFTypeRef?
        guard SecItemCopyMatching(frage as CFDictionary, &fund) == errSecSuccess, let daten = fund as? Data else { return nil }
        return try? JSONDecoder().decode(Verbindung.self, from: daten)
    }

    func sichere() throws {
        Verbindung.loesche()
        var neu = Verbindung.suche
        neu[kSecValueData as String] = try JSONEncoder().encode(self)
        // Nach dem ersten Entsperren lesbar, sonst bliebe das Widget auf dem Sperrbildschirm leer.
        neu[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let stand = SecItemAdd(neu as CFDictionary, nil)
        guard stand == errSecSuccess else { throw Fehler(text: "Der Schlüsselbund nimmt den Schlüssel nicht an (\(stand))") }
    }

    static func loesche() { SecItemDelete(suche as CFDictionary) }

    /// Nur https, damit der Schlüssel nie offen durchs Netz geht.
    static func pruefe(adresse: String, schluessel: String) throws -> Verbindung {
        var text = adresse.trimmingCharacters(in: .whitespacesAndNewlines)
        if !text.contains("://") { text = "https://" + text }
        guard let teile = URLComponents(string: text), teile.scheme == "https", let host = teile.host, !host.isEmpty else {
            throw Fehler(text: "Bitte die private Adresse eingeben, zum Beispiel macbook.beispiel.ts.net")
        }
        var key = schluessel.trimmingCharacters(in: .whitespacesAndNewlines)
        if key.hasPrefix("Bearer ") { key = String(key.dropFirst(7)) }
        guard !key.isEmpty else { throw Fehler(text: "Bitte den Schlüssel aus den Einstellungen von RED Loop einfügen") }
        let port = teile.port.map { ":\($0)" } ?? ""
        return Verbindung(adresse: "https://\(host)\(port)", schluessel: key)
    }
}

struct Fehler: LocalizedError {
    let text: String
    var errorDescription: String? { text }
}

struct Auftrag: Codable, Identifiable {
    let id: String
    let titel: String
    let projekt: String
    let status: String
    let prozent: Int
}

struct Projekt: Codable, Hashable {
    let name: String
    let tests: String?
}

struct Stand: Codable {
    let text: String
    let pause: Bool
    let laufen: Int
    let warten: Int
    let fehler: Int
    let schlange: Int
    let kontingent: Int?
    let auftraege: [Auftrag]
    let projekte: [Projekt]
}

/// Spricht mit RED Loop auf dem Mac. Freigeben geht hier bewusst nicht.
struct RedLoop {
    let verbindung: Verbindung

    static func verbunden() throws -> RedLoop {
        guard let v = Verbindung.lade() else { throw Fehler(text: "Öffne zuerst die App RED Loop und verbinde deinen Mac") }
        return RedLoop(verbindung: v)
    }

    func stand() async throws -> Stand {
        try JSONDecoder().decode(Stand.self, from: try await frage("status"))
    }

    func auftrag(_ text: String, projekt: String?) async throws -> String {
        var inhalt = ["text": text]
        if let projekt, !projekt.isEmpty { inhalt["projekt"] = projekt }
        return try await antwort("auftrag", inhalt)
    }

    func pause(_ an: Bool) async throws -> String { try await antwort("pause", ["an": an]) }

    private struct Antwort: Decodable { let text: String }
    private struct Problem: Decodable { let error: String }

    private func antwort(_ weg: String, _ inhalt: some Encodable) async throws -> String {
        let daten = try await frage(weg, inhalt: try JSONEncoder().encode(inhalt))
        return try JSONDecoder().decode(Antwort.self, from: daten).text
    }

    private func frage(_ weg: String, inhalt: Data? = nil) async throws -> Data {
        guard let url = URL(string: "\(verbindung.adresse)/kurz/\(weg)") else { throw Fehler(text: "Die Adresse stimmt nicht") }
        var bitte = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 12)
        bitte.setValue("Bearer \(verbindung.schluessel)", forHTTPHeaderField: "Authorization")
        if let inhalt {
            bitte.httpMethod = "POST"
            bitte.httpBody = inhalt
            bitte.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        let daten: Data, antwort: URLResponse
        do { (daten, antwort) = try await URLSession.shared.data(for: bitte) }
        catch { throw Fehler(text: "RED Loop ist nicht erreichbar. Ist Tailscale an und der Mac wach?") }
        guard let http = antwort as? HTTPURLResponse, http.statusCode == 200 else {
            throw Fehler(text: (try? JSONDecoder().decode(Problem.self, from: daten).error) ?? "RED Loop antwortet nicht richtig")
        }
        return daten
    }
}

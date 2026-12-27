import AppIntents

private func connected() throws -> Hub {
    guard let access = Access.load() else { throw HubError.text("Öffne zuerst die App RED Loop und verbinde sie") }
    return Hub(access: access)
}
struct GiveOrder: AppIntent {
    static let title: LocalizedStringResource = "Auftrag geben"
    static let description = IntentDescription("Legt einen Auftrag in RED Loop an. Freigeben musst du ihn dort selbst.")
    @Parameter(title: "Auftrag", requestValueDialog: "Was soll gebaut werden?") var text: String
    @Parameter(title: "Projekt") var project: String?
    func perform() async throws -> some IntentResult & ProvidesDialog { let said = try await connected().order(text, project: project ?? ""); return .result(dialog: "\(said)") }
}
struct HearStatus: AppIntent {
    static let title: LocalizedStringResource = "Stand hören"
    static let description = IntentDescription("Sagt, was in RED Loop läuft und was auf dich wartet.")
    func perform() async throws -> some IntentResult & ProvidesDialog { let said = try await connected().status().text; return .result(dialog: "\(said)") }
}
struct Shortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: GiveOrder(), phrases: ["Auftrag an \(.applicationName)", "Neuer Auftrag in \(.applicationName)"], shortTitle: "Auftrag geben", systemImageName: "hammer")
        AppShortcut(intent: HearStatus(), phrases: ["Stand von \(.applicationName)", "Was macht \(.applicationName)"], shortTitle: "Stand hören", systemImageName: "gauge")
    }
}
/// Fokus-Filter: Solange dieser Fokus an ist, macht RED Loop Pause.
struct QuietFocus: SetFocusFilterIntent {
    static let title: LocalizedStringResource = "RED Loop im Fokus"
    static let description = IntentDescription("Pausiert RED Loop, solange dieser Fokus an ist. Danach geht es weiter.")
    @Parameter(title: "Pausieren", default: false) var pause: Bool
    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "RED Loop", subtitle: pause ? "Macht Pause" : "Läuft weiter") }
    func perform() async throws -> some IntentResult {
        guard let access = Access.load() else { return .result() }
        let hub = Hub(access: access)
        if pause { if try await !hub.status().pause { try await hub.pause(true); Memory.pausedByFocus = true } }
        else if Memory.pausedByFocus { try await hub.pause(false); Memory.pausedByFocus = false }
        return .result()
    }
}

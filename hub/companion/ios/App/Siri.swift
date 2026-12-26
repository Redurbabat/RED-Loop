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

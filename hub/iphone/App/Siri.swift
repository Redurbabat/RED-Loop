import AppIntents

struct AuftragGeben: AppIntent {
    static var title: LocalizedStringResource = "Auftrag geben"
    static var description = IntentDescription("Legt einen Auftrag in RED Loop an. Freigeben musst du ihn dort selbst.")

    @Parameter(title: "Auftrag", requestValueDialog: "Was soll gebaut werden?")
    var text: String

    @Parameter(title: "Projekt")
    var projekt: String?

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let antwort = try await RedLoop.verbunden().auftrag(text, projekt: projekt)
        return .result(dialog: "\(antwort)")
    }
}

struct StandHoeren: AppIntent {
    static var title: LocalizedStringResource = "Stand hören"
    static var description = IntentDescription("Sagt, was in RED Loop läuft und was auf dich wartet.")

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let stand = try await RedLoop.verbunden().stand()
        return .result(dialog: "\(stand.text)")
    }
}

struct Kurzbefehle: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: AuftragGeben(), phrases: ["Auftrag an \(.applicationName)", "Neuer Auftrag in \(.applicationName)"], shortTitle: "Auftrag geben", systemImageName: "hammer")
        AppShortcut(intent: StandHoeren(), phrases: ["Stand von \(.applicationName)", "Was macht \(.applicationName)"], shortTitle: "Stand hören", systemImageName: "gauge")
    }
}

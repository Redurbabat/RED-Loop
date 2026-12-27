import AppIntents

struct GiveOrder: AppIntent {
    static let title: LocalizedStringResource = "Auftrag geben"
    static let description = IntentDescription("Legt einen Auftrag in RED Loop an. Freigeben musst du ihn dort selbst.")
    @Parameter(title: "Auftrag", requestValueDialog: "Was soll gebaut werden?") var text: String
    @Parameter(title: "Projekt") var project: String?
    static var parameterSummary: some ParameterSummary { Summary("Auftrag \(\.$text) an RED Loop") { \.$project } }
    func perform() async throws -> some IntentResult & ProvidesDialog & ReturnsValue<String> { let said = try await Local.load().order(text, project: project ?? ""); return .result(value: said, dialog: "\(said)") }
}
struct HearStatus: AppIntent {
    static let title: LocalizedStringResource = "Stand abfragen"
    static let description = IntentDescription("Sagt, was läuft und was auf dich wartet.")
    func perform() async throws -> some IntentResult & ProvidesDialog & ReturnsValue<String> { let said = try await Local.load().status().text; return .result(value: said, dialog: "\(said)") }
}
struct PauseLoop: AppIntent {
    static let title: LocalizedStringResource = "Pausieren oder weitermachen"
    @Parameter(title: "Pause", default: true) var on: Bool
    static var parameterSummary: some ParameterSummary { Summary("RED Loop Pause: \(\.$on)") }
    func perform() async throws -> some IntentResult & ProvidesDialog { let said = try await Local.load().pause(on); return .result(dialog: "\(said)") }
}
struct StopLoop: AppIntent {
    static let title: LocalizedStringResource = "Not-Stopp"
    static let description = IntentDescription("Hält sofort alles an.")
    func perform() async throws -> some IntentResult & ProvidesDialog { let said = try await Local.load().stop(); return .result(dialog: "\(said)") }
}
struct Shortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: GiveOrder(), phrases: ["Auftrag an \(.applicationName)"], shortTitle: "Auftrag geben", systemImageName: "hammer")
        AppShortcut(intent: HearStatus(), phrases: ["Stand von \(.applicationName)"], shortTitle: "Stand abfragen", systemImageName: "gauge")
        AppShortcut(intent: PauseLoop(), phrases: ["\(.applicationName) pausieren"], shortTitle: "Pause", systemImageName: "pause")
        AppShortcut(intent: StopLoop(), phrases: ["\(.applicationName) stopp"], shortTitle: "Not-Stopp", systemImageName: "stop")
    }
}

import AppKit
import SwiftUI
import WidgetKit

@main struct RedLoopMac: App {
    @NSApplicationDelegateAdaptor(Hand.self) private var hand
    var body: some Scene {
        SwiftUI.Window("RED Loop", id: "haupt") { Page().environmentObject(hand.engine).frame(minWidth: 420, minHeight: 480) }.defaultSize(width: 1280, height: 860)
            .commands {
                CommandGroup(replacing: .newItem) { Button("Neuer Auftrag") { hand.quick.show("") }.keyboardShortcut("n") }
                CommandGroup(after: .toolbar) { Button("Neu laden") { hand.engine.reload() }.keyboardShortcut("r"); Button("Im Browser öffnen") { hand.engine.browser() }.keyboardShortcut("b", modifiers: [.command, .shift]) }
            }
        Settings { SettingsView().environmentObject(hand.engine) }
    }
}
struct SettingsView: View {
    @AppStorage("kuerzel") private var key = Hotkey.usual.id
    var body: some View {
        Form {
            Picker("Neuer Auftrag, überall auf dem Mac", selection: $key) { ForEach(Hotkey.all) { Text($0.name).tag($0.id) }; Text("Aus").tag("aus") }.onChange(of: key) { _, _ in Hotkey.apply() }
            Text("Text aus jeder App: markieren, Rechtsklick, Dienste, «An RED Loop senden». Im Finder steht dasselbe bei Dateien und Ordnern.").foregroundStyle(.secondary)
        }.padding(20).frame(width: 460)
    }
}

@MainActor final class Hand: NSObject, NSApplicationDelegate {
    let engine = Engine()
    lazy var quick = Quick(engine: engine)
    func applicationDidFinishLaunching(_ note: Notification) {
        NSApp.servicesProvider = self; NSUpdateDynamicServices(); Hotkey.pressed = { [weak self] in self?.quick.show("") }; Hotkey.apply(); engine.start()
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { false }
    func applicationShouldHandleReopen(_ app: NSApplication, hasVisibleWindows: Bool) -> Bool { true }

    /// Dienst «An RED Loop senden» für markierten Text. Abgeschickt wird erst, wenn du es bestätigst.
    @objc func sendText(_ board: NSPasteboard, userData: String, error: AutoreleasingUnsafeMutablePointer<NSString>) {
        guard let text = board.string(forType: .string), !text.isEmpty else { error.pointee = "Kein Text gefunden"; return }
        quick.show(String(text.prefix(20_000)))
    }
    /// Derselbe Dienst im Finder, für eine Datei oder einen Ordner.
    @objc func sendFile(_ board: NSPasteboard, userData: String, error: AutoreleasingUnsafeMutablePointer<NSString>) {
        guard let url = (board.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL])?.first else { error.pointee = "Keine Datei gefunden"; return }
        engine.open("neu?ordner=" + (url.path.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "")); NSApp.activate(ignoringOtherApps: true)
    }
}

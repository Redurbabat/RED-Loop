import AppKit
import Carbon.HIToolbox
import SwiftUI

/// Kleines Fenster für einen Auftrag, von überall her.
@MainActor final class Quick {
    private let engine: Engine
    private var panel: NSPanel?
    init(engine: Engine) { self.engine = engine }
    func show(_ text: String) {
        panel?.close(); let p = Sheet(contentRect: NSRect(x: 0, y: 0, width: 520, height: 230), styleMask: [.titled, .closable, .fullSizeContentView], backing: .buffered, defer: false)
        p.title = "Auftrag an RED Loop"; p.isFloatingPanel = true; p.level = .floating; p.isReleasedWhenClosed = false; p.collectionBehavior = [.moveToActiveSpace, .fullScreenAuxiliary]
        p.contentView = NSHostingView(rootView: QuickView(text: text, projects: engine.status?.projekte.map(\.name) ?? []) { [weak self] in self?.panel?.close(); self?.panel = nil; Task { await self?.engine.look() } }); p.center(); panel = p; NSApp.activate(ignoringOtherApps: true); p.makeKeyAndOrderFront(nil)
    }
}
private final class Sheet: NSPanel { override var canBecomeKey: Bool { true }; override func cancelOperation(_ sender: Any?) { close() } }
struct QuickView: View {
    @State var text: String
    let projects: [String]
    let done: () -> Void
    @AppStorage("projekt") private var project = ""
    @State private var problem: String?
    @State private var busy = false
    @FocusState private var typing: Bool
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            TextField("Was soll gebaut werden?", text: $text, axis: .vertical).lineLimit(4...8).textFieldStyle(.roundedBorder).font(.body).focused($typing)
            HStack {
                if projects.count > 1 { Picker("Projekt", selection: $project) { ForEach(projects, id: \.self) { Text($0) } }.frame(maxWidth: 260) }
                Spacer(); Button("Abbrechen", role: .cancel, action: done).keyboardShortcut(.cancelAction); Button("Abschicken", action: send).keyboardShortcut(.return, modifiers: .command).buttonStyle(.borderedProminent).disabled(busy || text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
            if let problem { Text(problem).foregroundStyle(.red) } else { Text("Mit ⌘ und Eingabetaste abschicken").font(.callout).foregroundStyle(.secondary) }
        }.padding(20).frame(width: 520).onAppear { typing = true; if !projects.contains(project) { project = projects.first ?? "" } }
    }
    private func send() { busy = true; problem = nil; Task { do { _ = try await Local.load().order(text, project: project); done() } catch { problem = error.localizedDescription; busy = false } } }
}

/// Tastenkürzel, das in jeder App geht. Braucht keine Bedienungshilfen, weil macOS nur diese eine Kombination meldet.
struct Hotkey: Identifiable {
    var id: String, name: String, code: Int, mods: Int
    static let usual = Hotkey(id: "ctrl-opt-r", name: "⌃⌥R", code: kVK_ANSI_R, mods: controlKey | optionKey)
    static let all = [usual, Hotkey(id: "cmd-opt-r", name: "⌥⌘R", code: kVK_ANSI_R, mods: cmdKey | optionKey), Hotkey(id: "ctrl-opt-space", name: "⌃⌥Leertaste", code: kVK_Space, mods: controlKey | optionKey), Hotkey(id: "cmd-shift-l", name: "⇧⌘L", code: kVK_ANSI_L, mods: cmdKey | shiftKey)]
    @MainActor static var pressed: () -> Void = {}
    @MainActor private static var held: EventHotKeyRef?
    @MainActor private static var listening = false
    @MainActor static func apply() {
        if let held { UnregisterEventHotKey(held); self.held = nil }
        guard let k = all.first(where: { $0.id == UserDefaults.standard.string(forKey: "kuerzel") ?? usual.id }) else { return }
        if !listening { listening = true; var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed)); InstallEventHandler(GetApplicationEventTarget(), { _, _, _ in Task { @MainActor in Hotkey.pressed() }; return noErr }, 1, &spec, nil, nil) }
        RegisterEventHotKey(UInt32(k.code), UInt32(k.mods), EventHotKeyID(signature: 0x5245_444C, id: 1), GetApplicationEventTarget(), 0, &held)
    }
}

import SwiftUI

/// Ein Auftrag: worum es geht, was sich ändert, und die Entscheidung.
struct OrderView: View {
    @EnvironmentObject var model: Model
    let id: String
    let close: () -> Void
    @State private var detail: OrderDetail?
    @State private var problem: String?
    @State private var wish = ""
    @State private var open: Set<String> = []
    var body: some View {
        List {
            if let d = detail {
                Section { VStack(alignment: .leading, spacing: 6) { Text(d.titel).font(.title3.bold()); Text([d.projekt, d.status, d.tests].filter { !$0.isEmpty }.joined(separator: " · ")).font(.subheadline).foregroundStyle(.secondary) }; if d.laeuft { ProgressView(value: Double(d.prozent), total: 100).accessibilityLabel("Fortschritt") }; if !d.fehler.isEmpty { Label(d.fehler, systemImage: "exclamationmark.triangle").foregroundStyle(.red) } }
                if d.freigeben { Section { Button { Task { if await model.approve(d) { close() } } } label: { HStack { Image(systemName: "checkmark").accessibilityHidden(true); Text("Freigeben") }.font(.headline).foregroundStyle(.white).frame(maxWidth: .infinity) }.buttonStyle(.borderedProminent).tint(Color(red: 0.72, green: 0.12, blue: 0.25)).controlSize(.large).disabled(model.busy).listRowInsets(EdgeInsets()).listRowBackground(Color.clear) } footer: { if let p = model.problem { Text(p).foregroundStyle(.red) } } }
                ForEach(d.fragen, id: \.self) { f in Section { Text(f).font(.headline) } }
                if d.aendern || d.antworten { Section(d.antworten ? "Deine Antwort" : "Etwas ändern lassen") { TextField(d.antworten ? "Antwort" : "Was soll anders sein?", text: $wish, axis: .vertical).lineLimit(2...6); Button("Senden") { let t = wish; Task { await model.act { try await $0.decide(d.antworten ? "antworten" : "aendern", d.id, text: t) }; if model.problem == nil { close() } } }.disabled(wish.trimmingCharacters(in: .whitespaces).isEmpty || model.busy) } }
                if !d.einfach.isEmpty { Section("Einfach erklärt") { Text(d.einfach).textSelection(.enabled) } }
                if !d.bericht.isEmpty { Section("Bericht") { Text(d.bericht).textSelection(.enabled) } }
                if !d.dateien.isEmpty {
                    Section("Änderungen") {
                        ForEach(d.dateien) { f in
                            DisclosureGroup(isExpanded: Binding(get: { open.contains(f.name) }, set: { if $0 { open.insert(f.name) } else { open.remove(f.name) } })) { Changes(file: f).listRowInsets(EdgeInsets()) } label: { FileLine(file: f) }
                        }
                        if d.mehr > 0 { Text("Dazu \(d.mehr) weitere Dateien. Am Rechner siehst du alle.").font(.subheadline).foregroundStyle(.secondary) }
                    }
                }
                Section("Auftrag") { Text(d.text).textSelection(.enabled) }
                if d.laeuft { Section { Button("Stoppen", systemImage: "stop.fill", role: .destructive) { Task { await model.act { try await $0.decide("anhalten", d.id) }; await load() } } } }
            } else if let problem { ContentUnavailableView("Nicht geladen", systemImage: "wifi.exclamationmark", description: Text(problem)) } else { HStack { ProgressView(); Text("Wird geladen").foregroundStyle(.secondary) } }
        }.navigationTitle("Auftrag").navigationBarTitleDisplayMode(.inline).refreshable { await load() }.task { await load() }
    }
    private func load() async {
        if model.demo { detail = .sample; open = ["src/suche.ts"]; return }
        do { let d = try await model.hub?.detail(id); if detail == nil, let d, d.dateien.count <= 3 { open = Set(d.dateien.map(\.name)) }; detail = d; problem = nil } catch { problem = error.localizedDescription }
    }
}
private struct FileLine: View {
    let file: OrderDetail.File
    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text((file.name as NSString).lastPathComponent).font(.body.weight(.semibold)).lineLimit(1).truncationMode(.middle)
            HStack(spacing: 10) { Text(file.was).foregroundStyle(.secondary); Text("+\(file.plus)").foregroundStyle(Color.added); Text("−\(file.minus)").foregroundStyle(Color.red1) }.font(.subheadline.monospacedDigit())
        }.accessibilityElement(children: .ignore).accessibilityLabel("\(file.name), \(file.was), \(file.plus) Zeilen dazu, \(file.minus) weg")
    }
}
/// Zeilen brechen um, statt seitlich zu laufen. Zeichen und Farbe sagen dasselbe.
private struct Changes: View {
    let file: OrderDetail.File
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if file.zeilen.isEmpty { Text("Keine Textdatei").font(.subheadline).foregroundStyle(.secondary).padding(12) }
            ForEach(Array(file.zeilen.enumerated()), id: \.offset) { _, l in
                if l.art == "@" { Text(l.text).font(.footnote).foregroundStyle(.secondary).padding(.horizontal, 12).padding(.vertical, 6).frame(maxWidth: .infinity, alignment: .leading).background(Color(uiColor: .tertiarySystemFill)) }
                else { HStack(alignment: .firstTextBaseline, spacing: 8) { Text(l.art == "-" ? "−" : l.art).foregroundStyle(l.art == "+" ? Color.added : l.art == "-" ? .red1 : .secondary).frame(width: 12); Text(l.text.isEmpty ? " " : l.text).frame(maxWidth: .infinity, alignment: .leading) }.font(.footnote.monospaced()).padding(.horizontal, 10).padding(.vertical, 2).background(l.art == "+" ? Color.added.opacity(0.14) : l.art == "-" ? Color.red1.opacity(0.13) : .clear).accessibilityElement(children: .ignore).accessibilityLabel("\(l.art == "+" ? "Dazu: " : l.art == "-" ? "Weg: " : "")\(l.text)") }
            }
            if file.gekuerzt { Text("Gekürzt. Am Rechner siehst du alles.").font(.subheadline).foregroundStyle(.secondary).padding(12) }
        }
    }
}
extension Color { static let added = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 0.42, green: 0.86, blue: 0.62, alpha: 1) : UIColor(red: 0.05, green: 0.42, blue: 0.26, alpha: 1) }) }

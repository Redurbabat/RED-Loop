import SwiftUI

struct Setup: View {
    @EnvironmentObject var model: Model
    @State private var address = ""
    @State private var key = ""
    @State private var busy = false
    var body: some View {
        Form {
            Section {
                TextField("macbook.beispiel.ts.net", text: $address).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                SecureField("Schlüssel", text: $key)
            } header: { Text("Dein Rechner") } footer: { Text("Beides steht in RED Loop unter Einstellungen: «Privates Netz» und «Siri, Kurzbefehle und Widget». Der Schlüssel kann Aufträge anlegen und anhalten, aber nichts freigeben.") }
            if let p = model.problem { Text(p).foregroundStyle(.red) }
            Button { busy = true; Task { await model.connect(address: address, key: key); busy = false } } label: { HStack { Text("Verbinden"); if busy { Spacer(); ProgressView() } } }.disabled(address.isEmpty || key.isEmpty || busy)
        }.navigationTitle("RED Loop")
    }
}

struct Home: View {
    @EnvironmentObject var model: Model
    @State private var text = ""
    @State private var project = ""
    @State private var asking = false
    @State private var leaving = false
    @FocusState private var typing: Bool
    var body: some View {
        List {
            if let p = model.problem { Section { Label(p, systemImage: "wifi.exclamationmark").foregroundStyle(.red) } }
            if let s = model.status {
                Section {
                    HStack(spacing: 14) {
                        Image(systemName: s.symbol).font(.largeTitle).foregroundStyle(s.tint).accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 2) { Text(s.short).font(.title3.bold()); Text(s.text).font(.subheadline).foregroundStyle(.secondary) }
                    }.accessibilityElement(children: .combine)
                    Button(s.pause ? "Weiter" : "Pause", systemImage: s.pause ? "play.fill" : "pause.fill") { Task { await model.act { try await $0.pause(!s.pause); return nil } } }
                    Button("Not-Stopp", systemImage: "stop.fill", role: .destructive) { asking = true }
                }
                Section("Neuer Auftrag") {
                    TextField("Was soll gebaut werden?", text: $text, axis: .vertical).lineLimit(2...6).focused($typing)
                    if s.projekte.count > 1 { Picker("Projekt", selection: $project) { ForEach(s.projekte, id: \.name) { Text($0.name).tag($0.name) } } }
                    Button("Abschicken") { let t = text, p = project; typing = false; Task { await model.act { try await $0.order(t, project: p) }; if model.problem == nil { text = "" } } }.disabled(text.trimmingCharacters(in: .whitespaces).isEmpty || model.busy)
                }
                if !s.auftraege.isEmpty {
                    Section("Aufträge") { ForEach(s.auftraege) { o in
                        VStack(alignment: .leading, spacing: 6) { Text(o.titel); Text("\(o.projekt) · \(o.status)").font(.subheadline).foregroundStyle(.secondary); if o.prozent > 0 && o.prozent < 100 { ProgressView(value: Double(o.prozent), total: 100).accessibilityLabel("Fortschritt") } }.padding(.vertical, 2)
                    } }
                }
            } else if model.problem == nil { Section { HStack { ProgressView(); Text("Wird geladen").foregroundStyle(.secondary) } } }
            Section { Toggle("Live-Anzeige auf dem Sperrbildschirm", isOn: Binding(get: { model.live }, set: { on in Task { if on { await model.startLive() } else { await model.endLive() } } })); Button("Verbindung trennen", role: .destructive) { leaving = true } } footer: { if let n = model.note { Text(n) } }
        }
        .navigationTitle("RED Loop").refreshable { await model.refresh() }
        .task { while !Task.isCancelled { await model.refresh(); if project.isEmpty { project = model.status?.projekte.first?.name ?? "" }; try? await Task.sleep(for: .seconds(8)) } }
        .confirmationDialog("Sofort alles anhalten?", isPresented: $asking, titleVisibility: .visible) { Button("Anhalten", role: .destructive) { Task { await model.act { try await $0.stop() } } } }
        .confirmationDialog("Verbindung trennen? Der Schlüssel wird von diesem iPhone gelöscht.", isPresented: $leaving, titleVisibility: .visible) { Button("Trennen", role: .destructive) { Task { await model.forget() } } }
    }
}

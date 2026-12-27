import PhotosUI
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

/// iPhone: eine Seite nach der anderen. iPad: links die Liste, rechts der Auftrag.
struct Main: View {
    @EnvironmentObject var model: Model
    @State private var chosen: String?
    var body: some View {
        NavigationSplitView { Home(chosen: $chosen) } detail: {
            if let id = chosen { NavigationStack { OrderView(id: id) { chosen = nil } }.id(id) } else { ContentUnavailableView("Kein Auftrag gewählt", systemImage: "hammer", description: Text("Tippe links auf einen Auftrag. Dann siehst du, was sich ändert.")) }
        }.navigationSplitViewStyle(.balanced).task { if let d = model.demoOrder { chosen = d } }
    }
}

struct Home: View {
    @Binding var chosen: String?
    @EnvironmentObject var model: Model
    @State private var text = ""
    @State private var project = ""
    @State private var asking = false
    @State private var leaving = false
    @State private var picked: PhotosPickerItem?
    @State private var image: UIImage?
    @State private var camera = false
    @State private var rejecting: HubStatus.Order?
    @StateObject private var ear = Ear()
    @FocusState private var typing: Bool
    var body: some View {
        List(selection: $chosen) {
            if let p = model.problem { Section { Label(p, systemImage: "wifi.exclamationmark").foregroundStyle(.red); if let at = model.seen { Text("Stand von \(at.formatted(date: .abbreviated, time: .shortened))").font(.subheadline).foregroundStyle(.secondary) } } }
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
                    if let image { HStack { Image(uiImage: image).resizable().scaledToFill().frame(width: 64, height: 64).clipShape(.rect(cornerRadius: 10)).accessibilityLabel("Gewähltes Foto"); Spacer(); Button("Foto entfernen", systemImage: "xmark") { self.image = nil; picked = nil }.labelStyle(.iconOnly) } }
                    HStack {
                        Button(ear.on ? "Fertig" : "Sprechen", systemImage: ear.on ? "stop.circle.fill" : "mic") { typing = false; ear.toggle(before: text) { text = $0 } }.foregroundStyle(ear.on ? .red : .accentColor)
                        Spacer(); PhotosPicker(selection: $picked, matching: .images) { Label("Foto", systemImage: "photo") }
                        if UIImagePickerController.isSourceTypeAvailable(.camera) { Spacer(); Button("Kamera", systemImage: "camera") { camera = true } }
                    }.buttonStyle(.borderless).labelStyle(.titleAndIcon).font(.subheadline).frame(minHeight: 36)
                    if let p = ear.problem { Text(p).font(.subheadline).foregroundStyle(.red) }
                    Button("Abschicken") { send() }.disabled((text.trimmingCharacters(in: .whitespaces).isEmpty && image == nil) || model.busy)
                }
                if !model.waiting.isEmpty { Section("Wartet auf Netz") { ForEach(model.waiting) { w in Text(w.text).lineLimit(2).swipeActions { Button("Löschen", role: .destructive) { model.drop(w) } } } } }
                if !s.auftraege.isEmpty {
                    Section("Aufträge") { ForEach(s.auftraege) { o in
                        NavigationLink(value: o.id) { VStack(alignment: .leading, spacing: 6) { Text(o.titel); Text("\(o.projekt) · \(o.status)").font(.subheadline).foregroundStyle(Color(uiColor: .secondaryLabel)); if o.prozent > 0 && o.prozent < 100 { ProgressView(value: Double(o.prozent), total: 100).accessibilityLabel("Fortschritt") } }.padding(.vertical, 2) }
                        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                            if o.art == "freigabe" && s.darf == true { Button("Freigeben", systemImage: "checkmark") { quick(o.id) }.tint(.good) }
                            if o.art == "freigabe" && s.darf == true { Button("Verwerfen", systemImage: "trash", role: .destructive) { rejecting = o } }
                            if o.art == "laeuft" || o.art == "wartet" { Button("Stoppen", systemImage: "stop.fill", role: .destructive) { Task { await model.act { try await $0.decide("anhalten", o.id) } } } }
                        }
                    } }
                }
            } else if model.problem == nil { Section { HStack { ProgressView(); Text("Wird geladen").foregroundStyle(.secondary) } } }
            Section { Toggle("Live-Anzeige auf dem Sperrbildschirm", isOn: Binding(get: { model.live }, set: { on in Task { if on { await model.startLive() } else { await model.endLive() } } })); Button("Verbindung trennen", role: .destructive) { leaving = true } } footer: { if let n = model.note { Text(n) } }
        }
        .navigationTitle("RED Loop").onChange(of: picked) { _, p in Task { if let d = try? await p?.loadTransferable(type: Data.self) { image = UIImage(data: d) } } }
        .confirmationDialog("«\(rejecting?.titel ?? "")» verwerfen?", isPresented: Binding(get: { rejecting != nil }, set: { if !$0 { rejecting = nil } }), titleVisibility: .visible, presenting: rejecting) { o in Button("Verwerfen", role: .destructive) { Task { await model.act { try await $0.decide("verwerfen", o.id) } } } } message: { _ in Text("Die Änderungen sind danach weg.") }
        .fullScreenCover(isPresented: $camera) { Camera { image = $0 }.ignoresSafeArea() }.refreshable { await model.refresh() }
        .task { while !Task.isCancelled { await model.refresh(); if project.isEmpty { project = model.status?.projekte.first?.name ?? "" }; try? await Task.sleep(for: .seconds(8)) } }
        .confirmationDialog("Sofort alles anhalten?", isPresented: $asking, titleVisibility: .visible) { Button("Anhalten", role: .destructive) { Task { await model.act { try await $0.stop() } } } }
        .confirmationDialog("Verbindung trennen? Der Schlüssel wird von diesem iPhone gelöscht.", isPresented: $leaving, titleVisibility: .visible) { Button("Trennen", role: .destructive) { Task { await model.forget() } } }
    }
    private func send() {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines), p = project; typing = false; ear.stop()
        Task {
            if let image, let data = image.forHub() { await model.act { try await $0.share(data, text: t, project: p) }; if model.problem == nil { text = ""; self.image = nil; picked = nil } }
            else if await model.order(t, project: p) { text = "" }
        }
    }
    /// Beim Wischen wird zuerst der genaue Stand geholt, damit nie etwas Neueres freigegeben wird.
    private func quick(_ id: String) { Task { guard let hub = model.hub else { return }; do { let d = try await hub.detail(id); if d.freigeben { _ = await model.approve(d) } else { model.problem = "Dieser Auftrag wartet nicht mehr" } } catch { model.problem = error.localizedDescription } } }
}

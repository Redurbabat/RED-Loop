import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// «Teilen, An RED Loop»: Bildschirmfoto oder Text wird ein Auftrag.
@objc(ShareViewController) final class ShareViewController: UIViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        let view = ShareForm(items: (extensionContext?.inputItems as? [NSExtensionItem])?.flatMap { $0.attachments ?? [] } ?? []) { [weak self] in self?.extensionContext?.completeRequest(returningItems: nil) }
        let host = UIHostingController(rootView: view); addChild(host); host.view.frame = self.view.bounds; host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]; self.view.addSubview(host.view); host.didMove(toParent: self)
    }
}
struct ShareForm: View {
    var items: [NSItemProvider]
    var done: () -> Void
    @State private var text = ""
    @State private var project = ""
    @State private var projects: [String] = []
    @State private var image: UIImage?
    @State private var problem: String?
    @State private var busy = false
    var body: some View {
        NavigationStack {
            Form {
                if let image { Image(uiImage: image).resizable().scaledToFit().frame(maxHeight: 220).frame(maxWidth: .infinity).accessibilityLabel("Geteiltes Bild") }
                TextField(image == nil ? "Was soll gebaut werden?" : "Was soll anders sein? (freiwillig)", text: $text, axis: .vertical).lineLimit(3...8)
                if projects.count > 1 { Picker("Projekt", selection: $project) { ForEach(projects, id: \.self) { Text($0).tag($0) } } }
                if let problem { Text(problem).foregroundStyle(.red) }
            }
            .navigationTitle("An RED Loop").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Abbrechen", action: done) }
                ToolbarItem(placement: .confirmationAction) { if busy { ProgressView() } else { Button("Senden") { Task { await send() } }.disabled(image == nil && text.trimmingCharacters(in: .whitespaces).isEmpty) } }
            }
        }.tint(.red1).task { await load() }
    }
    private func load() async {
        for p in items {
            if p.hasItemConformingToTypeIdentifier(UTType.image.identifier), image == nil { image = await picture(p) }
            else if p.hasItemConformingToTypeIdentifier(UTType.url.identifier), let url = try? await p.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL, !url.isFileURL { text += (text.isEmpty ? "" : "\n") + url.absoluteString }
            else if p.hasItemConformingToTypeIdentifier(UTType.plainText.identifier), let t = try? await p.loadItem(forTypeIdentifier: UTType.plainText.identifier) as? String { text += (text.isEmpty ? "" : "\n") + t }
        }
        guard let access = Access.load() else { problem = "Öffne zuerst die App RED Loop und verbinde sie"; return }
        do { projects = try await Hub(access: access).status().projekte.map(\.name); project = projects.first ?? "" } catch { problem = error.localizedDescription }
    }
    private func picture(_ p: NSItemProvider) async -> UIImage? {
        let data: Data? = await withCheckedContinuation { c in _ = p.loadDataRepresentation(forTypeIdentifier: UTType.image.identifier) { d, _ in c.resume(returning: d) } }
        return data.flatMap(UIImage.init(data:))
    }
    /// iPhone-Fotos sind oft HEIC. RED Loop nimmt JPEG, höchstens 2000 Punkte breit.
    private func small(_ image: UIImage) -> Data? {
        let z = min(1, 2600 / max(image.size.width * image.scale, image.size.height * image.scale)), size = CGSize(width: image.size.width * image.scale * z, height: image.size.height * image.scale * z), format = UIGraphicsImageRendererFormat(); format.scale = 1
        return UIGraphicsImageRenderer(size: size, format: format).image { _ in image.draw(in: CGRect(origin: .zero, size: size)) }.jpegData(compressionQuality: 0.85)
    }
    private func send() async {
        guard let access = Access.load() else { return }
        busy = true; defer { busy = false }
        do { let hub = Hub(access: access); if let image, let data = small(image) { _ = try await hub.share(data, text: text, project: project) } else { _ = try await hub.order(text, project: project) }; done() } catch { problem = error.localizedDescription }
    }
}

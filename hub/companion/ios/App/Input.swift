import AVFoundation
import Speech
import SwiftUI

/// Hört zu und schreibt mit, auf Deutsch. Wenn das iPhone es kann, bleibt der Ton auf dem Gerät.
@MainActor final class Ear: ObservableObject {
    @Published var on = false
    @Published var problem: String?
    private let engine = AVAudioEngine()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var job: SFSpeechRecognitionTask?
    private var write: ((String) -> Void)?

    func toggle(before: String, write: @escaping (String) -> Void) { if on { stop() } else { Task { await start(before: before, write: write) } } }
    private func start(before: String, write: @escaping (String) -> Void) async {
        problem = nil
        let speech = await withCheckedContinuation { c in SFSpeechRecognizer.requestAuthorization { c.resume(returning: $0) } }
        guard speech == .authorized, await AVAudioApplication.requestRecordPermission() else { problem = "Erlaube Mikrofon und Spracherkennung in den iPhone-Einstellungen"; return }
        guard let ears = SFSpeechRecognizer(locale: Locale(identifier: "de-CH")) ?? SFSpeechRecognizer(), ears.isAvailable else { problem = "Die Spracherkennung ist gerade nicht bereit"; return }
        do {
            let session = AVAudioSession.sharedInstance(); try session.setCategory(.record, mode: .measurement, options: .duckOthers); try session.setActive(true, options: .notifyOthersOnDeactivation)
            let request = SFSpeechAudioBufferRecognitionRequest(); request.shouldReportPartialResults = true; request.requiresOnDeviceRecognition = ears.supportsOnDeviceRecognition; request.addsPunctuation = true
            let input = engine.inputNode, format = input.outputFormat(forBus: 0)
            guard format.sampleRate > 0 else { problem = "Kein Mikrofon gefunden"; return }
            input.removeTap(onBus: 0); input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in request.append(buffer) }
            engine.prepare(); try engine.start(); self.request = request; self.write = write; on = true
            let lead = before.trimmingCharacters(in: .whitespacesAndNewlines)
            job = ears.recognitionTask(with: request) { [weak self] result, error in
                let text = result?.bestTranscription.formattedString, done = result?.isFinal == true || error != nil
                Task { @MainActor in if let text { self?.write?(lead.isEmpty ? text : "\(lead) \(text)") }; if done { self?.stop() } }
            }
        } catch { problem = "Das Mikrofon geht gerade nicht"; stop() }
    }
    func stop() {
        guard on || engine.isRunning else { return }
        engine.stop(); engine.inputNode.removeTap(onBus: 0); request?.endAudio(); request = nil; on = false
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}
struct Camera: UIViewControllerRepresentable {
    let done: (UIImage) -> Void
    @Environment(\.dismiss) private var dismiss
    func makeCoordinator() -> Hand { Hand(self) }
    func makeUIViewController(context: Context) -> UIImagePickerController { let c = UIImagePickerController(); c.sourceType = .camera; c.delegate = context.coordinator; return c }
    func updateUIViewController(_ c: UIImagePickerController, context: Context) {}
    final class Hand: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let camera: Camera
        init(_ camera: Camera) { self.camera = camera }
        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) { if let i = info[.originalImage] as? UIImage { camera.done(i) }; camera.dismiss() }
        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { camera.dismiss() }
    }
}
extension UIImage {
    /// RED Loop nimmt JPEG, lange Seite höchstens 2600 Punkte.
    func forHub() -> Data? {
        let z = min(1, 2600 / max(size.width * scale, size.height * scale)), to = CGSize(width: size.width * scale * z, height: size.height * scale * z), format = UIGraphicsImageRendererFormat(); format.scale = 1
        return UIGraphicsImageRenderer(size: to, format: format).image { _ in draw(in: CGRect(origin: .zero, size: to)) }.jpegData(compressionQuality: 0.85)
    }
}

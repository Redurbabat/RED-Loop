import XCTest

/// Klickt eine fremde App im Simulator durch. Welche, steht in RED_APP. Funde und Bilder landen in RED_OUT.
final class Walker: XCTestCase {
    struct Found: Codable, Hashable { let what: String; let level: String; let place: String }
    struct Result: Codable { var found: [Found]; var clicks: Int; var typed: Int; var photos: [String]; var risky: [String]; var late: Bool }
    let risky = try! NSRegularExpression(pattern: "lösch|entfern|delete|remove|kauf|\\bbuy\\b|bezahl|\\bpay\\b|bestell|\\border\\b|send|abmeld|log ?out|sign ?out|publish|veröffentlich|zurücksetz|reset|kündig|abo\\b", options: .caseInsensitive)
    var result = Result(found: [], clicks: 0, typed: 0, photos: [], risky: [], late: false)
    var out = URL(fileURLWithPath: "/tmp")
    var app: XCUIApplication!

    func add(_ what: String, _ level: String, _ place: String) { if !result.found.contains(where: { $0.what == what }) { result.found.append(Found(what: what, level: level, place: place)) } }
    func isRisky(_ s: String) -> Bool { risky.firstMatch(in: s, range: NSRange(s.startIndex..., in: s)) != nil }
    func photo(_ name: String) {
        guard result.photos.count < 14 else { return }
        let file = "ios-\(result.photos.count).png"
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: out.appendingPathComponent(file)); result.photos.append("\(file)\t\(name)")
    }
    func save() { if let d = try? JSONEncoder().encode(result) { try? d.write(to: out.appendingPathComponent("ios.json")) } }
    func start() { app.terminate(); app.launch(); _ = app.wait(for: .runningForeground, timeout: 20); sleep(1) }
    /// Kurzer Fingerabdruck der Ansicht: Ändert er sich nach dem Tippen nicht, tat der Knopf nichts.
    func view() -> String { app.debugDescription.replacingOccurrences(of: "0x[0-9a-f]+", with: "", options: .regularExpression) }
    func buttons() -> [(label: String, index: Int)] {
        let all = app.buttons.allElementsBoundByIndex
        return all.enumerated().compactMap { i, b in b.exists && b.isEnabled && b.isHittable ? (b.label, i) : nil }
    }
    func measure(_ place: String) {
        let screen = app.frame
        for b in app.buttons.allElementsBoundByIndex.prefix(60) where b.exists && b.isHittable {
            if b.label.isEmpty { add("Ein Knopf hat keinen Namen für VoiceOver", "stört", place) }
            if b.frame.width < 40 || b.frame.height < 28 { add("«\(b.label)» ist sehr klein zum Tippen (\(Int(b.frame.width)) x \(Int(b.frame.height)))", "stört", place) }
            if b.frame.maxX > screen.maxX + 2 && b.frame.minX < screen.maxX { add("«\(b.label)» ist am Rand abgeschnitten", "stört", place) }
        }
        if app.staticTexts.count == 0 && app.buttons.count == 0 && app.images.count == 0 { add("Die Ansicht ist leer", "schlimm", place) }
    }
    func type(_ place: String) {
        for field in app.textFields.allElementsBoundByIndex.prefix(4) where field.exists && field.isHittable && field.isEnabled {
            let name = field.placeholderValue ?? field.label; field.tap(); field.typeText("Zoë 42"); result.typed += 1
            if !((field.value as? String) ?? "").contains("42") { add("Das Feld «\(name)» nimmt den Text nicht an", "schlimm", place) }
        }
    }

    func testWalk() throws {
        let env = ProcessInfo.processInfo.environment; guard let id = env["RED_APP"], let folder = env["RED_OUT"] else { return XCTFail("RED_APP und RED_OUT fehlen") }
        continueAfterFailure = true; out = URL(fileURLWithPath: folder); app = XCUIApplication(bundleIdentifier: id); let until = Date().addingTimeInterval(8 * 60); start()
        // Die Frage nach Rechten (Mitteilungen, Kamera) wird abgelehnt.
        addUIInterruptionMonitor(withDescription: "Rechte") { alert in for t in ["Nicht erlauben", "Don’t Allow", "Don't Allow", "Abbrechen", "Cancel"] where alert.buttons[t].exists { alert.buttons[t].tap(); return true }; return false }
        guard app.state == .runningForeground else { add("Die App startet nicht", "schlimm", "Start"); save(); return }
        photo("Start"); measure("Start"); var done = Set<String>(), queue: [[String]] = buttons().map { [$0.label] }
        while !queue.isEmpty {
            if Date() > until || result.clicks >= 50 { result.late = true; break }
            let path = queue.removeFirst(), label = path.last!, place = path.dropLast().isEmpty ? "Start" : path.dropLast().map { "«\($0)»" }.joined(separator: ", dann ")
            if label.isEmpty || !done.insert(label).inserted { continue }; if isRisky(label) { result.risky.append(label); continue }
            start(); var lost = false; for step in path.dropLast() { let b = app.buttons[step].firstMatch; if b.exists && b.isHittable { b.tap(); usleep(500_000) } else { lost = true; break } }; if lost { continue }
            let b = app.buttons[label].firstMatch; guard b.exists, b.isHittable else { continue }; let chosen = b.isSelected, before = view(); b.tap(); result.clicks += 1; usleep(900_000)
            if app.state != .runningForeground { if app.state == .notRunning { add("Die App stürzt ab bei «\(label)»", "schlimm", place) }; save(); continue }
            if view() == before { if !chosen { add("«\(label)» tut nichts", "schlimm", place) } } else { let here = path.map { "«\($0)»" }.joined(separator: ", dann "); photo("Nach \(here)"); measure(here); type(here); if path.count < 3 { for next in buttons() where !done.contains(next.label) { queue.append(path + [next.label]) } } }
            save()
        }
        save()
    }
}

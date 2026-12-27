import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

struct Entry: TimelineEntry { var date: Date; var status: HubStatus?; var problem: String? }
struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry(date: .now, status: .sample) }
    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) { if context.isPreview { completion(placeholder(in: context)) } else { Task { completion(await load()) } } }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) { Task { completion(Timeline(entries: [await load()], policy: .after(.now + 15 * 60))) } }
    private func load() async -> Entry {
        guard let access = Access.load() else { return Entry(date: .now, problem: "Öffne die App zum Verbinden") }
        do { return Entry(date: .now, status: try await Hub(access: access).status()) } catch { return Entry(date: .now, problem: "Nicht erreichbar") }
    }
}
struct StandView: View {
    var entry: Entry
    @Environment(\.widgetFamily) private var family
    var body: some View {
        Group {
            if let s = entry.status {
                switch family {
                case .accessoryInline: Text("RED Loop: \(s.short)")
                case .accessoryCircular: ZStack { AccessoryWidgetBackground(); VStack(spacing: 0) { Image(systemName: s.symbol); Text("\(s.warten > 0 ? s.warten : s.laufen)").font(.headline) } }
                case .accessoryRectangular: VStack(alignment: .leading) { Text(s.short).font(.headline); Text(s.auftraege.first?.titel ?? "Nichts zu tun").lineLimit(2) }
                default: VStack(alignment: .leading, spacing: 8) { Image(systemName: s.symbol).font(.title).foregroundStyle(s.tint); Text(s.short).font(.headline); if let o = s.auftraege.first { Text(o.titel).font(.subheadline).foregroundStyle(.secondary).lineLimit(3) }; Spacer(minLength: 0) }.frame(maxWidth: .infinity, alignment: .leading)
                }
            } else { Text(entry.problem ?? "RED Loop").font(.subheadline) }
        }.containerBackground(.background, for: .widget)
    }
}
struct StandWidget: Widget {
    var body: some WidgetConfiguration { StaticConfiguration(kind: "stand", provider: Provider()) { StandView(entry: $0) }.configurationDisplayName("RED Loop").description("Was läuft und was auf dich wartet.").supportedFamilies([.systemSmall, .systemMedium, .accessoryInline, .accessoryCircular, .accessoryRectangular]) }
}
struct LiveWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: LiveAttributes.self) { context in
            let s = context.state
            VStack(alignment: .leading, spacing: 8) {
                HStack { Text("RED Loop").font(.subheadline.bold()).foregroundStyle(Color.red1); Spacer(); Text(line(s)).font(.subheadline).foregroundStyle(.secondary) }
                Text(s.titel).font(.headline).lineLimit(2)
                if s.laufen > 0 && !s.pause { ProgressView(value: Double(min(100, max(0, s.prozent))), total: 100).tint(.red1) }
                if context.isStale { Text("Stand ist älter als eine Stunde").font(.footnote).foregroundStyle(.secondary) }
            }.padding(16)
        } dynamicIsland: { context in
            let s = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) { Text("RED Loop").font(.subheadline.bold()) }
                DynamicIslandExpandedRegion(.trailing) { Text(line(s)).font(.subheadline) }
                DynamicIslandExpandedRegion(.bottom) { VStack(alignment: .leading) { Text(s.titel).lineLimit(1); if s.laufen > 0 && !s.pause { ProgressView(value: Double(min(100, max(0, s.prozent))), total: 100).tint(.red1) } } }
            } compactLeading: { Image(systemName: s.pause ? "pause.fill" : s.warten > 0 ? "hand.raised.fill" : "play.fill").foregroundStyle(Color.red1) } compactTrailing: { Text(s.warten > 0 ? "\(s.warten)" : s.pause ? "–" : "\(s.prozent) %") } minimal: { Image(systemName: s.warten > 0 ? "hand.raised.fill" : "play.fill").foregroundStyle(Color.red1) }
        }
    }
    private func line(_ s: LiveAttributes.ContentState) -> String { s.warten > 0 ? "\(s.warten) \(s.warten == 1 ? "wartet" : "warten") auf dich" : s.pause ? "Angehalten" : s.laufen == 1 ? "1 läuft" : "\(s.laufen) laufen" }
}
/// Schalter im Kontrollzentrum: Pause und weiter.
@available(iOS 18.0, *) struct PauseControl: ControlWidget {
    struct Now: ControlValueProvider {
        let previewValue = false
        func currentValue() async throws -> Bool { guard let access = Access.load() else { return false }; return (try? await Hub(access: access).status().pause) ?? Memory.seen?.status.pause ?? false }
    }
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "com.bbtred.redloop.hub.pause", provider: Now()) { paused in
            ControlWidgetToggle("RED Loop", isOn: paused, action: PauseIntent()) { on in Label(on ? "Pause" : "Arbeitet", systemImage: on ? "pause.circle.fill" : "play.circle.fill") }.tint(.orange)
        }.displayName("RED Loop pausieren").description("Hält nach dem laufenden Schritt an.")
    }
}
@available(iOS 18.0, *) struct PauseIntent: SetValueIntent {
    static let title: LocalizedStringResource = "RED Loop pausieren"
    @Parameter(title: "Pause") var value: Bool
    func perform() async throws -> some IntentResult { guard let access = Access.load() else { throw HubError.text("Öffne zuerst die App und verbinde sie") }; try await Hub(access: access).pause(value); return .result() }
}
@main struct RedLoopWidgets: WidgetBundle {
    var body: some Widget {
        StandWidget(); LiveWidget()
        if #available(iOS 18.0, *) { PauseControl() }
    }
}

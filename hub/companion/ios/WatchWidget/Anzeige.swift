import SwiftUI
import WidgetKit

struct Mark: TimelineEntry { var date: Date; var status: HubStatus? }
/// Die Watch hat keinen Schlüssel. Sie zeigt, was die App zuletzt vom iPhone bekommen hat.
struct Marks: TimelineProvider {
    private var now: Mark { let s = Memory.seen; return Mark(date: .now, status: s.map { $0.at > .now - 6 * 3600 ? $0.status : nil } ?? nil) }
    func placeholder(in context: Context) -> Mark { Mark(date: .now, status: .sample) }
    func getSnapshot(in context: Context, completion: @escaping (Mark) -> Void) { completion(context.isPreview ? placeholder(in: context) : now) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Mark>) -> Void) { completion(Timeline(entries: [now], policy: .after(.now + 30 * 60))) }
}
struct MarkView: View {
    var mark: Mark
    @Environment(\.widgetFamily) private var family
    private var part: Double { Double(min(100, max(0, mark.status?.auftraege.first { $0.art == "laeuft" }?.prozent ?? 0))) / 100 }
    var body: some View {
        let s = mark.status
        Group {
            switch family {
            case .accessoryInline: Text("RED Loop: \(s?.short ?? "öffnen")")
            case .accessoryRectangular:
                VStack(alignment: .leading, spacing: 2) { Text(s?.short ?? "RED Loop").font(.headline).widgetAccentable(); Text(s?.auftraege.first?.titel ?? "App öffnen").lineLimit(1); if part > 0 { ProgressView(value: part) } }.frame(maxWidth: .infinity, alignment: .leading)
            case .accessoryCorner: Image(systemName: s?.symbol ?? "circle.dashed").font(.title2).widgetLabel { ProgressView(value: part) { Text(s?.short ?? "RED Loop") } }
            default: Gauge(value: part) { Image(systemName: s?.symbol ?? "circle.dashed") } currentValueLabel: { if let s, s.warten > 0 { Text("\(s.warten)") } else { Image(systemName: s?.symbol ?? "circle.dashed") } }.gaugeStyle(.accessoryCircularCapacity)
            }
        }.containerBackground(.clear, for: .widget)
    }
}
@main struct RedLoopMarks: Widget {
    var body: some WidgetConfiguration { StaticConfiguration(kind: "zifferblatt", provider: Marks()) { MarkView(mark: $0) }.configurationDisplayName("RED Loop").description("Fortschritt und was auf dich wartet.").supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline, .accessoryCorner]) }
}

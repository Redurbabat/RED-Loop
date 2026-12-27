import SwiftUI
import WidgetKit

struct Entry: TimelineEntry { var date: Date; var status: HubStatus? }
/// Liest den Stand, den die App zuletzt abgelegt hat. Ältere als eine Stunde gelten nicht mehr.
struct Provider: TimelineProvider {
    private var now: Entry { let s = (try? Data(contentsOf: Place.seen)).flatMap { try? JSONDecoder().decode(Seen.self, from: $0) }; return Entry(date: .now, status: s.flatMap { $0.at > .now - 3600 || $0.status.laufen == 0 ? $0.status : nil }) }
    func placeholder(in context: Context) -> Entry { Entry(date: .now, status: .sample) }
    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) { completion(context.isPreview ? placeholder(in: context) : now) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) { completion(Timeline(entries: [now], policy: .after(.now + 15 * 60))) }
}
struct StandView: View {
    var entry: Entry
    @Environment(\.widgetFamily) private var family
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let s = entry.status {
                Label(s.short, systemImage: s.symbol).font(.headline).foregroundStyle(s.warten > 0 || s.fehler > 0 ? Color.red : .primary)
                ForEach(s.auftraege.prefix(family == .systemSmall ? 1 : 3)) { o in VStack(alignment: .leading, spacing: 3) { Text(o.titel).font(.subheadline).lineLimit(family == .systemSmall ? 3 : 1); if o.art == "laeuft" { ProgressView(value: Double(min(100, max(0, o.prozent))), total: 100) } } }
                if s.auftraege.isEmpty { Text("Nichts zu tun").foregroundStyle(.secondary) }
            } else { Text("RED Loop").font(.headline); Text("Öffne die App, dann erscheint hier der Stand.").font(.subheadline).foregroundStyle(.secondary) }
            Spacer(minLength: 0)
        }.frame(maxWidth: .infinity, alignment: .leading).containerBackground(.background, for: .widget)
    }
}
@main struct StandWidget: Widget { var body: some WidgetConfiguration { StaticConfiguration(kind: "stand", provider: Provider()) { StandView(entry: $0) }.configurationDisplayName("RED Loop").description("Was läuft und was auf dich wartet.").supportedFamilies([.systemSmall, .systemMedium]) } }

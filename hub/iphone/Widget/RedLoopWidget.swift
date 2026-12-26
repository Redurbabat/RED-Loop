import SwiftUI
import WidgetKit

struct Eintrag: TimelineEntry {
    let date: Date
    let stand: Stand?
    let problem: String?
}

struct Quelle: TimelineProvider {
    func placeholder(in context: Context) -> Eintrag { Eintrag(date: .now, stand: nil, problem: nil) }

    func getSnapshot(in context: Context, completion: @escaping (Eintrag) -> Void) {
        Task { completion(await hole()) }
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<Eintrag>) -> Void) {
        Task { completion(Timeline(entries: [await hole()], policy: .after(.now.addingTimeInterval(15 * 60)))) }
    }

    private func hole() async -> Eintrag {
        do { return Eintrag(date: .now, stand: try await RedLoop.verbunden().stand(), problem: nil) }
        catch { return Eintrag(date: .now, stand: nil, problem: error.localizedDescription) }
    }
}

struct Ansicht: View {
    let eintrag: Eintrag
    @Environment(\.widgetFamily) private var groesse

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("RED Loop").font(.caption).fontWeight(.semibold).foregroundStyle(.secondary)
            if let s = eintrag.stand {
                Text(s.pause ? "Pause" : s.laufen == 0 ? "Bereit" : s.laufen == 1 ? "1 läuft" : "\(s.laufen) laufen").font(.title2).bold()
                Text(s.warten == 0 ? "Nichts offen" : s.warten == 1 ? "1 wartet auf dich" : "\(s.warten) warten auf dich").foregroundStyle(s.warten == 0 ? Color.secondary : Color.red)
                if s.fehler > 0 { Text("\(s.fehler) Fehler").foregroundStyle(.red) }
                if groesse != .systemSmall, let a = s.auftraege.first {
                    Text(a.titel).fontWeight(.semibold).lineLimit(1).padding(.top, 4)
                    Text("\(a.projekt), \(a.status)").font(.caption).foregroundStyle(.secondary).lineLimit(1)
                }
                Spacer(minLength: 0)
                Text(eintrag.date, style: .time).font(.caption2).foregroundStyle(.secondary)
            } else if let problem = eintrag.problem {
                Text(problem).font(.caption)
                Spacer(minLength: 0)
            }
        }
        .font(.subheadline)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .containerBackground(.background, for: .widget)
    }
}

@main
struct RedLoopWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "ch.red-loop.stand", provider: Quelle()) { Ansicht(eintrag: $0) }
            .configurationDisplayName("RED Loop")
            .description("Was läuft und was auf dich wartet.")
            .supportedFamilies([.systemSmall, .systemMedium])
    }
}

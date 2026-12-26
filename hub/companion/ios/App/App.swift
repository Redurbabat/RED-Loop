import SwiftUI

@main struct RedLoopHubApp: App {
    @StateObject private var model = Model()
    @Environment(\.scenePhase) private var phase
    var body: some Scene {
        WindowGroup { Root().environmentObject(model).tint(.red1) }
            .onChange(of: phase) { _, new in if new == .active { Task { await model.refresh() } } }
    }
}
struct Root: View {
    @EnvironmentObject var model: Model
    var body: some View {
        if let access = model.access {
            TabView {
                NavigationStack { Home() }.tabItem { Label("Stand", systemImage: "gauge.with.dots.needle.33percent") }
                Web(address: access.address).ignoresSafeArea(.container, edges: .bottom).tabItem { Label("Alles", systemImage: "square.grid.2x2") }
            }
        } else { NavigationStack { Setup() } }
    }
}

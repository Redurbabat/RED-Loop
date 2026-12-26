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
    var body: some View { if model.access == nil { NavigationStack { Setup() } } else { NavigationStack { Home() } } }
}

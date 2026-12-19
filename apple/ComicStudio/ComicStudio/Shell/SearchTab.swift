import SwiftUI

/// R23's stub until Library search arrives: the system search tab with a field that ⌘F focuses. It does not search yet,
/// and says so plainly instead of showing an empty result, with a way to the Library.
struct SearchTab: View {
    /// Set by ⌘F; the tab focuses its field and clears the request.
    @Binding var focusRequested: Bool
    let onBrowseLibrary: () -> Void
    @State private var query = ""
    @State private var isSearching = false

    var body: some View {
        content
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(DSColor.paper.ignoresSafeArea())
            .navigationTitle("Search")
            .searchable(text: $query, isPresented: $isSearching, prompt: "Search comics")
            .onAppear(perform: focusIfRequested)
            .onChange(of: focusRequested) { _, _ in focusIfRequested() }
    }

    @ViewBuilder
    private var content: some View {
        if query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            ContentUnavailableView {
                Label("Search the Library", systemImage: "magnifyingglass")
            } description: {
                Text("Type a comic’s title.")
            }
            .accessibilityIdentifier("search.empty")
        } else {
            ContentUnavailableView {
                Label("Search isn’t available right now.", systemImage: "magnifyingglass")
            } description: {
                Text("Browse the Library for now.")
            } actions: {
                Button("Go to the Library", action: onBrowseLibrary)
                    .buttonStyle(.bordered)
                    .controlSize(.large)
                    .tint(DSColor.ink)
                    .accessibilityIdentifier("search.browseLibrary")
            }
        }
    }

    private func focusIfRequested() {
        guard focusRequested else { return }
        focusRequested = false
        isSearching = true
    }
}

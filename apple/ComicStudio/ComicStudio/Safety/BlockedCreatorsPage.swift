import SwiftUI

/// The creators the person has blocked, each by the comic they were blocked over, with the way back. The Account sheet
/// pushes it on its own navigation stack.
struct BlockedCreatorsPage: View {
    @State private var network = NetworkStatus.shared
    private var store: BlockedCreatorsStore { .shared }

    var body: some View {
        AccountPersonPage { _ in
            Group {
                if let creators = store.blocking.list?.entries {
                    if creators.isEmpty { nobody } else { list(creators) }
                } else if store.hasFailed || network.isOffline {
                    notLoaded
                } else {
                    ProgressView("Loading")
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .accessibilityIdentifier("blocked.loading")
                }
            }
            .blocksCreators()
            .task { await store.read() }
            .onChange(of: network.isOffline) { _, isOffline in
                if !isOffline { store.refresh() }
            }
        }
        .navigationTitle("Blocked creators")
        .navigationBarTitleDisplayMode(.inline)
    }

    private var nobody: some View {
        ContentUnavailableView {
            Label(BlockWords.empty, systemImage: "hand.raised")
        } description: {
            Text("You can block a creator from a comic’s menu, or from More while you read it.")
        }
        .accessibilityIdentifier("blocked.empty")
    }

    private func list(_ creators: [BlockedCreators.Entry]) -> some View {
        List {
            Section {
                ForEach(creators) { creator in BlockedCreatorRow(creator: creator) }
            } footer: {
                Text("You don’t see their comics while you’re signed in. A link to one still opens it.")
                    .foregroundStyle(DSColor.muted)
            }
        }
    }

    private var notLoaded: some View {
        List {
            VStack(alignment: .leading, spacing: 12) {
                Text(network.isOffline ? BlockWords.notLoadedOffline : BlockWords.notLoaded)
                    .foregroundStyle(DSColor.ink)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("blocked.problem")
                if !network.isOffline {
                    Button("Try again") { store.refresh() }
                        .buttonStyle(OutlineButtonStyle())
                        .accessibilityIdentifier("blocked.retry")
                }
            }
            .padding(.vertical, 4)
        }
    }
}

private struct BlockedCreatorRow: View {
    let creator: BlockedCreators.Entry
    @Environment(BlockAsk.self) private var ask
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 10))
            : AnyLayout(HStackLayout(spacing: 12))
        layout {
            Text(verbatim: creator.name)
                .foregroundStyle(DSColor.ink)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityIdentifier("blocked.creator")
            Button { ask.unblock(creator) } label: {
                LibrarySecondaryLabel(title: "Unblock", systemImage: nil)
            }
            // A plain button keeps its own touch area in a list's row.
            .buttonStyle(.plain)
            .disabled(ask.isWorking)
            .accessibilityLabel("Unblock " + creator.nameInSentence)
            .accessibilityHint("Shows their comics in the Library again.")
            .accessibilityInputLabels(["Unblock", "Unblock " + creator.nameInSentence])
            .accessibilityIdentifier("blocked.unblock")
        }
        .padding(.vertical, 4)
    }
}

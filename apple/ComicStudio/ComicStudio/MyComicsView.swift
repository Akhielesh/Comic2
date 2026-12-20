import SwiftUI

/// R70, EXPERIENCE § 2.2: My comics while everyone is signed out (until native sign-in and the native list arrive): one
/// sentence and Sign in, which opens the studio's own sign-in in the workspace for now, then the comics already on this
/// device. The top bar carries the account avatar and New comic, which opens the workspace on the studio's own start
/// (R72). There is no web dashboard here any more: one web view, in the workspace, serves the studio (app-map bug 6).
struct MyComicsView: View {
    let onNewComic: () -> Void
    let onSignIn: () -> Void
    @Environment(\.shellScrollToTopRequests) private var scrollToTopRequests
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private static let top = "myComics.top"

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 32) {
                    signedOutPanel
                        .id(Self.top)
                    OnThisDeviceSection()
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 16)
                .frame(maxWidth: 720, alignment: .leading)
                .frame(maxWidth: .infinity)
            }
            .onChange(of: scrollToTopRequests) { _, _ in
                withAnimation(reduceMotion ? nil : .default) {
                    proxy.scrollTo(Self.top, anchor: .top)
                }
            }
        }
        .background(DSColor.paper.ignoresSafeArea())
        .navigationTitle("My comics")
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                AccountAvatarButton()
                Button(action: onNewComic) {
                    Image(systemName: "plus")
                        .imageScale(.large)
                }
                .accessibilityLabel("New comic")
                .accessibilityHint("Starts a new comic in the studio.")
                .accessibilityInputLabels(["New comic", "Plus", "Add"])
                .accessibilityIdentifier("myComics.newComic")
            }
        }
        .navigationDestination(for: OnDeviceComicRoute.self) { route in
            ReaderView(comicID: route.id)
        }
    }

    private var signedOutPanel: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Make comics, and keep them on every device.")
                .font(.title3)
                .foregroundStyle(DSColor.ink)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("myComics.signedOut")
            Button(action: onSignIn) {
                Text("Sign in")
                    .font(.headline)
                    .foregroundStyle(DSColor.onInk)
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.borderedProminent)
            .tint(DSColor.ink)
            .accessibilityIdentifier("myComics.signIn")
        }
    }
}

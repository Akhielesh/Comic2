import SwiftUI

/// Fold to turn's choice, and whether this device has a hinge to turn with (Reader settings offers it only then).
enum FoldToTurn {
    static let optedInKey = "ComicStudio.foldToTurn"
    static let hasHingeKey = "ComicStudio.foldToTurn.hasHinge"
}

extension View {
    /// Attach to the page surface so navigation controls stay still while the paper turns. `showsOption` adds the
    /// choice to the navigation bar, for a reader without settings of its own.
    @ViewBuilder
    func foldPageTurning(page: Int, canAdvance: Bool, isReading: Bool, showsOption: Bool = true,
                         advance: @escaping () -> Void) -> some View {
        #if COMIC_STUDIO_HAS_DUO_SDK && os(iOS) && !targetEnvironment(macCatalyst)
        if #available(iOS 27.1, *) {
            modifier(HingePageTurning(page: page, canAdvance: canAdvance, isReading: isReading,
                                      showsOption: showsOption, advance: advance))
        } else {
            self
        }
        #else
        self
        #endif
    }
}

#if COMIC_STUDIO_HAS_DUO_SDK && os(iOS) && !targetEnvironment(macCatalyst)
@available(iOS 27.1, *)
private struct HingePageTurning: ViewModifier {
    let page: Int
    let canAdvance: Bool
    let isReading: Bool
    let showsOption: Bool
    let advance: () -> Void

    @AppStorage(FoldToTurn.optedInKey) private var optedIn = false
    @AppStorage(FoldToTurn.hasHingeKey) private var knownHinge = false
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.layoutDirection) private var direction
    @GestureState private var touching = false
    @State private var visible = false
    @State private var hasHinge = false
    @State private var openAngle: Double?
    @State private var lastAngle: Double?
    @State private var fold = FoldPageTurn()
    @State private var completedFolds = 0

    init(page: Int, canAdvance: Bool, isReading: Bool, showsOption: Bool, advance: @escaping () -> Void) {
        self.page = page
        self.canAdvance = canAdvance
        self.isReading = isReading
        self.showsOption = showsOption
        self.advance = advance
    }

    private var observing: Bool { visible && scenePhase == .active && isReading }
    private var canTurn: Bool { observing && hasHinge && optedIn && canAdvance && !touching }

    func body(content: Content) -> some View {
        let curl = reduceMotion ? 0 : fold.progress
        let confirmation = fold.confirmationTime
        content
            .overlay {
                if curl > 0 {
                    LinearGradient(colors: [.clear, .black.opacity(0.17 * curl)],
                                   startPoint: .center, endPoint: .trailing)
                        .allowsHitTesting(false)
                        .accessibilityHidden(true)
                }
            }
            .rotation3DEffect(.degrees((direction == .rightToLeft ? 9 : -9) * curl),
                              axis: (x: 0, y: 1, z: 0), anchor: .leading, perspective: 0.35)
            .simultaneousGesture(
                DragGesture(minimumDistance: 0).updating($touching) { _, down, _ in down = true },
                isEnabled: hasHinge && optedIn
            )
            .toolbar {
                if hasHinge && showsOption {
                    ToolbarItem(placement: .topBarTrailing) {
                        Menu {
                            Toggle("Fold to turn pages", isOn: $optedIn)
                        } label: {
                            Label("Page-turn options", systemImage: "book.pages")
                        }
                        .accessibilityHint("Open the device fully, fold it partway, then reopen it to turn a page.")
                    }
                }
            }
            .dsHaptic(.foldTurnCompleted, trigger: completedFolds)
            .onAppear { visible = true }
            .onDisappear {
                visible = false
                clearHinge()
            }
            .onHingeChange(isEnabled: observing) { _, context in
                guard observing, let hinge = context.hinge else {
                    clearHinge()
                    return
                }
                hasHinge = true
                if !knownHinge { knownHinge = true }
                let degrees = hinge.angle.degrees
                guard degrees.isFinite, hinge.status == .fullyOpen || hinge.status == .partiallyOpen else {
                    openAngle = nil
                    lastAngle = nil
                    fold.reset()
                    return
                }
                // Use the device's own fully-open reading as the reference.
                if hinge.status == .fullyOpen { openAngle = degrees }
                guard let openAngle else { return }
                lastAngle = 180 - abs(degrees - openAngle)
                sample()
            }
            .onChange(of: canTurn) { _, _ in restart() }
            .onChange(of: page) { _, _ in restart() }
            .onGeometryChange(for: CGSize.self) { $0.size } action: { _ in restart() }
            .task(id: confirmation) {
                // Hinge updates can stop completely when the reader holds the device still.
                guard let confirmation else { return }
                let delay = max(0, confirmation - ProcessInfo.processInfo.systemUptime)
                do { try await Task.sleep(for: .seconds(delay)) } catch { return }
                guard !Task.isCancelled, fold.confirmationTime == confirmation else { return }
                sample()
            }
    }

    private func sample() {
        if fold.update(angle: lastAngle, at: ProcessInfo.processInfo.systemUptime, canAdvance: canTurn) {
            completedFolds += 1
            advance()
        }
    }

    private func restart() {
        fold.reset()
        if canTurn { sample() }
    }

    private func clearHinge() {
        hasHinge = false
        openAngle = nil
        lastAngle = nil
        fold.reset()
    }
}
#endif

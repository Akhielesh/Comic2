import Combine
import GameController
import SwiftUI

/// How to turn and zoom (EXPERIENCE § 5.2), from Reader settings: one line for each gesture that counts in this comic,
/// VoiceOver's own while it is on, and the keys once there is a keyboard. `ReaderGestureGroup` decides which.
struct ReaderGesturesPage: View {
    let manner: ReadingManner

    @AppStorage(ReaderPreferenceKey.keepsButtons) private var keepsButtons = false
    @State private var hasKeyboard = false
    @Environment(\.accessibilityVoiceOverEnabled) private var voiceOverIsOn
    @Environment(\.accessibilitySwitchControlEnabled) private var switchControlIsOn
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        List {
            ForEach(ReaderGestureGroup.all(manner, usesVoiceOver: voiceOverIsOn,
                                           buttonsStay: keepsButtons || switchControlIsOn, hasKeyboard: hasKeyboard)) { group in
                Section {
                    ForEach(group.gestures) { line($0) }
                } header: {
                    if let title = group.title { Text(title).foregroundStyle(DSColor.muted) }
                }
            }
        }
        .navigationTitle("How to turn and zoom")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { look() }
        .onReceive(NotificationCenter.default.publisher(for: .GCKeyboardDidConnect)
            .receive(on: DispatchQueue.main)) { _ in look() }
        .onReceive(NotificationCenter.default.publisher(for: .GCKeyboardDidDisconnect)
            .receive(on: DispatchQueue.main)) { _ in look() }
    }

    private func look() {
        hasKeyboard = GCKeyboard.coalesced != nil
    }

    /// The largest text needs the whole width for its words.
    @ViewBuilder
    private func line(_ gesture: ReaderGesture) -> some View {
        let words = Text(gesture.words).fixedSize(horizontal: false, vertical: true)
        if typeSize.isAccessibilitySize {
            words.foregroundStyle(DSColor.ink)
        } else {
            Label { words } icon: {
                Image(systemName: gesture.symbol).accessibilityHidden(true)
            }
            .foregroundStyle(DSColor.ink)
        }
    }
}

private extension ReaderGesture {
    var symbol: String {
        switch self {
        case .turn, .threeFingers: return "hand.draw"
        case .middleTap: return "hand.tap"
        case .panel, .zoom: return "plus.magnifyingglass"
        case .pinch: return "arrow.up.left.and.arrow.down.right"
        case .pageNumber: return "arrow.left.and.right"
        case .scroll: return "arrow.up.and.down"
        case .sideTap: return "arrow.down"
        case .clock: return "clock"
        case .twoFingers: return "pause.fill"
        case .rotor: return "arrow.clockwise"
        case .arrowKeys, .scrollKeys, .spaceKey, .homeAndEndKeys: return "keyboard"
        }
    }
}

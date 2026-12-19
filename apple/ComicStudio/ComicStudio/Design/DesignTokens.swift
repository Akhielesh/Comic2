import SwiftUI
import UIKit

/// The colour tokens (R100, EXPERIENCE § 9.1 K1–K8). Each is a colour set in Assets.xcassets with light, dark and
/// Increase Contrast appearances; the reader's three stay the same in every appearance. New surfaces use these, never a
/// literal colour; any new pair is added to § 9.1 with its measured contrast first. The lint checks that every name
/// here has its colour set.
enum DSColor {
    /// The page: #FFFFFF / #0A0A0A (K1). Also the launch screen.
    static let paper = Color("Paper")
    /// Rows, cards and tags on the page: #F4F4F4 / #1A1A1A (K2, K4).
    static let paperRaised = Color("PaperRaised")
    /// Text and icons, and the app's tint: #0A0A0A / #FAFAFA (K1, R13).
    static let ink = Color("Ink")
    /// A label on an ink-filled button: #FFFFFF / #0A0A0A (K6).
    static let onInk = Color("OnInk")
    /// Facts, captions and notes: #5C5C5C / #A3A3A3, #404040 / #D4D4D4 with Increase Contrast (K3, K4).
    static let muted = Color("Muted")
    /// Field and bordered-button edges: #919191 / #7F7F7F, #545454 with Increase Contrast (K5).
    static let controlEdge = Color("ControlEdge")
    /// Switch and selection tracks: ink, and #737373 in dark mode so a white knob never sits on white (K7).
    static let switchTrack = Color("SwitchTrack")
    /// The reader's paper, ink and night room, the same in light and dark (K8).
    static let readerPaper = Color("ReaderPaper")
    static let readerInk = Color("ReaderInk")
    static let readerNight = Color("ReaderNight")
}

/// The same tokens for UIKit (web view backgrounds, bar appearances). Each resolves for the current traits.
extension UIColor {
    static let dsPaper = token("Paper", fallback: .systemBackground)
    static let dsPaperRaised = token("PaperRaised", fallback: .secondarySystemBackground)
    static let dsInk = token("Ink", fallback: .label)
    static let dsOnInk = token("OnInk", fallback: .systemBackground)
    static let dsMuted = token("Muted", fallback: .secondaryLabel)
    static let dsControlEdge = token("ControlEdge", fallback: .separator)
    static let dsSwitchTrack = token("SwitchTrack", fallback: .label)
    static let dsReaderPaper = token("ReaderPaper", fallback: .white)
    static let dsReaderInk = token("ReaderInk", fallback: .black)
    static let dsReaderNight = token("ReaderNight", fallback: .black)

    private static func token(_ name: String, fallback: UIColor) -> UIColor {
        UIColor(named: name, in: .main, compatibleWith: nil) ?? fallback
    }
}

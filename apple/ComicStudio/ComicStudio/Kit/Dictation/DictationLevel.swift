import Foundation

/// How loud the microphone hears someone, from 0 (a quiet room) to 1 (a clear voice near it).
public enum DictationLevel {
    /// Decibels below the loudest sound there is. The take asks for sound as it is, without the system making it louder,
    /// so a voice at arm's length sits well below.
    static let quietRoom = -52.0
    static let clearVoice = -22.0

    /// `power` is the mean of the samples' squares, each from -1 to 1.
    public static func level(power: Double) -> Double {
        guard power > 0, power.isFinite else { return 0 }
        let decibels = 10 * log10(power)
        return min(1, max(0, (decibels - quietRoom) / (clearVoice - quietRoom)))
    }

    /// Up at once, down a little at a time, so the sign does not flicker between two syllables.
    public static func shown(_ level: Double, after last: Double) -> Double {
        max(level, last * 0.7)
    }
}

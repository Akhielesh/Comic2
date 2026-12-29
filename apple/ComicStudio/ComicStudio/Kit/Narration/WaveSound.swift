import Foundation

/// A mono, 16-bit WAV in memory: what a device voice renders, so it plays through the same player as a recording.
public struct WaveSound: Equatable, Sendable {
    public let sampleRate: Int
    public private(set) var samples: [Int16] = []

    public init(sampleRate: Int) {
        self.sampleRate = max(1, sampleRate)
    }

    public var seconds: Double { Double(samples.count) / Double(sampleRate) }

    public mutating func append(_ more: some Sequence<Int16>) {
        samples.append(contentsOf: more)
    }

    /// Floating samples run from -1 to 1; anything louder is clipped, and a broken sample is silence.
    public mutating func append(floats more: some Sequence<Float>) {
        samples.append(contentsOf: more.lazy.map { value in
            value.isFinite ? Int16(max(-1, min(1, value)) * 32_767) : 0
        })
    }

    public static func silence(seconds: Double, sampleRate: Int = 22_050) -> WaveSound {
        var sound = WaveSound(sampleRate: sampleRate)
        sound.samples = Array(repeating: 0, count: max(1, Int(seconds * Double(sound.sampleRate))))
        return sound
    }

    public var data: Data {
        let bytes = samples.count * 2
        var data = Data(capacity: 44 + bytes)
        func put<Value: FixedWidthInteger>(_ value: Value) {
            withUnsafeBytes(of: value.littleEndian) { data.append(contentsOf: $0) }
        }
        data.append(contentsOf: "RIFF".utf8)
        put(UInt32(36 + bytes))
        data.append(contentsOf: "WAVEfmt ".utf8)
        put(UInt32(16))
        put(UInt16(1)) // PCM
        put(UInt16(1)) // mono
        put(UInt32(sampleRate))
        put(UInt32(sampleRate * 2))
        put(UInt16(2))
        put(UInt16(16))
        data.append(contentsOf: "data".utf8)
        put(UInt32(bytes))
        samples.withUnsafeBufferPointer { values in
            for value in values { put(value) }
        }
        return data
    }
}

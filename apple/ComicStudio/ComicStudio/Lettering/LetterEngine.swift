#if canImport(ComicKit)
import ComicKit
#endif
import Foundation
import JavaScriptCore

/// Plans the letters of a page: where each balloon goes, how its words break and what is drawn. The web decides that in
/// its own code (dreamstreamcomicstudio/shared/comic/lettering), so the app runs the same code, and a comic looks the
/// same in both.
///
/// The script gets the comic's document and a way to measure words, and nothing else: no network, no files, no window. It
/// runs on its own queue, starts with the first page that needs it and goes again when memory is short.
actor LetterEngine {
    static let shared = LetterEngine(files: .shipped)

    /// A page's letters and the typefaces they were measured with.
    struct Plan: Sendable {
        let drawing: LetterDrawing
        let faces: LetterFaces
    }

    private enum Trouble: Error { case cannotStart, cannotDraw }

    private struct Request: Hashable, Sendable {
        let letters: LetterSource
        let aspect: Double
        let shownWidth: Int
    }

    private let files: LetterFiles
    // Planning a page can take a tenth of a second. That is for a thread of its own, not for one of the few that all
    // asynchronous work shares.
    private let queue = DispatchSerialQueue(label: "ai.dreamstreamstudio.comicstudio.letters", qos: .userInitiated)
    nonisolated var unownedExecutor: UnownedSerialExecutor { queue.asUnownedSerialExecutor() }

    private var script: JSContext?
    private var faces: LetterFaces?
    private var openBook: LetterBook?
    /// What is known of the pages planned last, a refusal too, so a page is planned once for each size it is shown at.
    private var plans: [Request: Result<LetterDrawing, any Error>] = [:]
    private var recent = RecentPages<Request>()

    init(files: LetterFiles) {
        self.files = files
    }

    /// The letters of one page, or nil when they cannot be drawn, or not within a time anybody would wait. `aspect` is
    /// the art's width over its height, and `shownWidth` the page's width on the screen in points.
    nonisolated func plan(_ letters: LetterSource, aspect: Double, shownWidth: Int, within seconds: Double = 20) async -> Plan? {
        let request = Request(letters: letters, aspect: aspect, shownWidth: max(1, shownWidth))
        let work = Task(priority: .userInitiated) { try? await self.plan(request) }
        return await withTaskCancellationHandler {
            await FirstAnswer<Plan??>.value(of: work, within: seconds)
        } onCancel: {
            // A page that was turned past before its turn came is not planned.
            work.cancel()
        } ?? nil
    }

    /// Lets go of the script, the comic in it and the typefaces. The next page starts them again.
    func letGo() {
        script = nil
        openBook = nil
        faces = nil
        plans = [:]
        recent = RecentPages()
    }

    private func plan(_ request: Request) throws -> Plan {
        try Task.checkCancellation()
        let faces = try self.faces ?? LetterFaces(files)
        self.faces = faces
        if let known = plans[request] {
            recent.use(request)
            return Plan(drawing: try known.get(), faces: faces)
        }
        let result = Result { try autoreleasepool { try drawing(request, faces: faces) } }
        plans[request] = result
        recent.use(request)
        for old in recent.letGo(needed: [request]) { plans[old] = nil }
        return Plan(drawing: try result.get(), faces: faces)
    }

    private func drawing(_ request: Request, faces: LetterFaces) throws -> LetterDrawing {
        let script = try self.script ?? start()
        self.script = script
        let letters = request.letters
        if openBook != letters.book {
            openBook = nil
            guard letters.book.answer.count <= LetterBook.largest,
                  let answer = String(data: letters.book.answer, encoding: .utf8) else { throw Trouble.cannotDraw }
            let measure: @convention(block) (String, String, Int, Bool, Double) -> Double = { words, family, weight, italic, size in
                guard size > 0, size.isFinite else { return .nan }
                return faces.width(LetterText(words: words, family: family, weight: weight, isItalic: italic, size: size))
            }
            // An Objective-C block, which is what the script can call.
            _ = try call("open", [answer, unsafeBitCast(measure, to: AnyObject.self)], in: script)
            openBook = letters.book
        }
        let written = try call("letters", [letters.page, letters.language, request.aspect, request.shownWidth], in: script)
        guard written.isString, let text = written.toString() else { throw Trouble.cannotDraw }
        return try LetterDrawing(Data(text.utf8))
    }

    private func start() throws -> JSContext {
        let source = try String(contentsOf: files.engine, encoding: .utf8)
        guard let script = JSContext() else { throw Trouble.cannotStart }
        script.evaluateScript(source)
        guard script.exception == nil else { throw Trouble.cannotStart }
        return script
    }

    /// Calls one of the script's three functions (lettering/entry.ts). What the script threw is not kept or written
    /// down: it can hold words of the comic.
    private func call(_ name: String, _ arguments: [Any], in script: JSContext) throws -> JSValue {
        script.exception = nil
        let answer = script.objectForKeyedSubscript("Letters")?.invokeMethod(name, withArguments: arguments)
        guard script.exception == nil, let answer else {
            script.exception = nil
            throw Trouble.cannotDraw
        }
        return answer
    }
}

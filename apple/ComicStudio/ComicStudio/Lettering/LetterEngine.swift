#if canImport(ComicKit)
import ComicKit
#endif
import Foundation
import JavaScriptCore

/// Plans the letters of a page, or the whole of it: where each frame and each balloon goes, how the words break and what
/// is drawn. The web decides that in its own code (dreamstreamcomicstudio/shared/comic), so the app runs the same code,
/// and a comic looks the same in both.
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

    /// A whole page and the typefaces it was measured with.
    struct Page: Sendable {
        let sheet: SheetDrawing
        let faces: LetterFaces
    }

    private enum Trouble: Error { case cannotStart, cannotDraw }

    private struct Request: Hashable, Sendable {
        enum Kind: Hashable, Sendable {
            case letters(shownWidth: Int)
            case page(roomWidth: Double, roomHeight: Double)
        }

        let letters: LetterSource
        let aspect: Double
        let kind: Kind
    }

    private enum Answer: Sendable {
        case letters(LetterDrawing)
        case page(SheetDrawing)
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
    private var answers: [Request: Result<Answer, any Error>] = [:]
    private var recent = RecentPages<Request>()

    init(files: LetterFiles) {
        self.files = files
    }

    /// The letters of one page, or nil when they cannot be drawn, or not within a time anybody would wait. `aspect` is
    /// the art's width over its height, and `shownWidth` the page's width on the screen in points.
    nonisolated func plan(_ letters: LetterSource, aspect: Double, shownWidth: Int, within seconds: Double = 20) async -> Plan? {
        let request = Request(letters: letters, aspect: aspect, kind: .letters(shownWidth: max(1, shownWidth)))
        guard let (answer, faces) = await value(within: seconds, of: { try? await self.answer(request) }),
              case .letters(let drawing) = answer else { return nil }
        return Plan(drawing: drawing, faces: faces)
    }

    /// One page drawn whole, or why the app does not draw it. `aspect` is the shape of the page's own drawing once its
    /// file is here, and 0 before: then the document's record of it counts.
    nonisolated func page(_ letters: LetterSource, aspect: Double = 0, place: LetterPlace,
                          within seconds: Double = 20) async -> Result<Page, SheetDrawing.Cannot> {
        await value(within: seconds) {
            do {
                let page = try await self.planned(letters, aspect: aspect, room: place.room)
                // Only now is its shape known, and with it whether it scrolls here, which makes it wider.
                let own = place.room(aspect: page.sheet.drawing.width / page.sheet.drawing.height)
                return .success(own == place.room ? page : try await self.planned(letters, aspect: aspect, room: own))
            } catch {
                return .failure(error as? SheetDrawing.Cannot ?? .drawing)
            }
        } ?? .failure(.drawing)
    }

    private func planned(_ letters: LetterSource, aspect: Double, room: (width: Double, height: Double)) throws -> Page {
        let request = Request(letters: letters, aspect: aspect, kind: .page(roomWidth: room.width, roomHeight: room.height))
        guard case (.page(let sheet), let faces) = try answer(request) else { throw SheetDrawing.Cannot.drawing }
        return Page(sheet: sheet, faces: faces)
    }

    /// Work on the engine's queue, for as long as anybody would wait. nil after that, or without an answer.
    private nonisolated func value<Value: Sendable>(within seconds: Double, of work: @escaping @Sendable () async -> Value?) async -> Value? {
        let work = Task(priority: .userInitiated) { await work() }
        return await withTaskCancellationHandler {
            await FirstAnswer<Value??>.value(of: work, within: seconds)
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
        answers = [:]
        recent = RecentPages()
    }

    private func answer(_ request: Request) throws -> (Answer, LetterFaces) {
        try Task.checkCancellation()
        let faces = try self.faces ?? LetterFaces(files)
        self.faces = faces
        if let known = answers[request] {
            recent.use(request)
            return (try known.get(), faces)
        }
        let result = Result { try autoreleasepool { try written(request, faces: faces) } }
        answers[request] = result
        recent.use(request)
        for old in recent.letGo(needed: [request]) { answers[old] = nil }
        return (try result.get(), faces)
    }

    private func written(_ request: Request, faces: LetterFaces) throws -> Answer {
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
        let about: [Any] = [letters.page, letters.language, request.aspect]
        switch request.kind {
        case .letters(let shownWidth):
            return .letters(try LetterDrawing(text(try call("letters", about + [shownWidth], in: script))))
        case .page(let roomWidth, let roomHeight):
            return .page(try SheetDrawing(text(try call("page", about + [roomWidth, roomHeight], in: script))))
        }
    }

    private func text(_ answer: JSValue) throws -> Data {
        guard answer.isString, let text = answer.toString() else { throw Trouble.cannotDraw }
        return Data(text.utf8)
    }

    private func start() throws -> JSContext {
        let source = try String(contentsOf: files.engine, encoding: .utf8)
        guard let script = JSContext() else { throw Trouble.cannotStart }
        script.evaluateScript(source)
        guard script.exception == nil else { throw Trouble.cannotStart }
        return script
    }

    /// Calls one of the script's four functions (lettering/entry.ts). What the script threw is not kept or written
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

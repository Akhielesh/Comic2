import Foundation

/// Read to me as a state machine: which line is being read, what follows it, and what stops it (EXPERIENCE § 5.9). It
/// plays nothing: every call returns the commands the player carries out in order (`PublishedNarrator`), and the player
/// answers with the token of the command that ended, so an answer that arrives late, after a skip or a page turn,
/// changes nothing.
///
/// - After the last line of a page comes a short breath, then the page turns and the next line starts. A page with no
///   words rests a moment and turns too. After the last page, with the same breath, the reading is over.
/// - A page the person turns to takes over: the reading goes on from its first line. In a vertical comic, which is one
///   column, scrolling is no turn: the voice keeps its line while its page is still partly in sight, and goes along
///   once the person has let the column come to rest without it. Until then it does not turn a page of its own.
/// - Changing the edition pauses on the same line in the new edition.
/// - Several things can hold the voice at once (the person, a phone call, a sheet over the pages). The call and the
///   sheet let go by themselves; the voice goes on only when nothing holds it any more.
/// - A comic made for it opens with the reading ready: on the first line of the page shown, and silent until Play.
public struct NarrationQueue: Equatable, Sendable {
    public typealias Stop = NarrationScript.Stop

    /// Why the voice is quiet. `interruption` and `covered` end on their own; the others wait for Play.
    public enum Hold: Hashable, Sendable {
        case person, edition, sleepTimer, outputLost, voiceOver
        case interruption, covered
    }

    public enum Status: Equatable, Sendable {
        case idle, playing, paused
    }

    public enum Command: Equatable, Sendable {
        /// Show this page (a position in the script's pages).
        case turn(page: Int)
        /// These lines are next, soonest first: fetch or render them ahead, and let go of any others.
        case prepare([Int])
        /// Read this line from its start, then answer `lineFinished`.
        case speak(line: Int, token: Int)
        /// Stay quiet this long, then answer `waitFinished`.
        case wait(seconds: Double, token: Int)
        /// Stop the line under way where it is, to go on from there.
        case hold
        case resume
        /// Drop the line or the wait under way.
        case silence
        case rate(NarrationSpeed)
        case report(NarrationProblem)
        /// The book is read to its end.
        case finish
        /// The reading is over before the end.
        case stop
    }

    private enum Phase: Equatable, Sendable {
        /// Nothing is under way: Play starts the stop from its beginning.
        case ready
        case speaking
        /// The last line of a page is read; the page turns after the breath.
        case breathing
        /// The page has just turned; its first line starts once the turn has settled.
        case settling
        /// On a page with no words.
        case resting
    }

    /// The breath between a page's last line and the turn, and the hold on a page with no words (the web's values).
    public static let breath = 0.45
    public static let rest = 2.0
    /// A page that has just turned settles before its first line, so flipping through pages does not start each one.
    public static let settle = 0.35
    /// How many lines after the current one are fetched or rendered ahead.
    public static let linesAhead = 2
    /// How many breaths the voice waits for a column that is being scrolled. A finger can hold it for as long as it likes.
    static let mostWaits = 10

    public private(set) var script = NarrationScript.empty
    public private(set) var stop: Stop = .page(0)
    public private(set) var isActive = false
    /// Ready since the comic opened, and never played: the bar is there, and everything else is as without it.
    public private(set) var isReady = false
    public private(set) var holds: Set<Hold> = []
    public private(set) var speed: NarrationSpeed
    public private(set) var sleep = NarrationSleepTimer.off
    private var phase = Phase.ready
    private var token = 0
    /// The page the reader shows, as far as the reading knows: its own turns, and the ones the reader reports.
    private var shownPage = 0
    /// The person has scrolled another page to the reading line than the one being read, which is still partly in sight.
    private var isAside = false
    /// They are still scrolling it, and how many breaths the voice has waited for that.
    private var isScrolling = false
    private var waits = 0
    /// Back after a launch on a line whose page is not the one shown, which only Play and the skip buttons bring back.
    private var waitsElsewhere = false

    public init(speed: NarrationSpeed = .normal) {
        self.speed = speed
    }

    public var status: Status {
        guard isActive else { return .idle }
        return holds.isEmpty ? .playing : .paused
    }

    public var isPlaying: Bool { status == .playing }

    /// The reading is on, playing or paused, and not just ready.
    public var hasBegun: Bool { isActive && !isReady }

    /// The line being read or waiting; nil on a page with no words and when nothing is being read.
    public var line: NarrationLine? {
        guard isActive, case .line(let index) = stop, script.lines.indices.contains(index) else { return nil }
        return script.lines[index]
    }

    /// The words being read, as one value: what goes along with them starts at their beginning when it changes. The same
    /// line in another edition is another passage, whatever its words there, because it is read from its start again.
    public struct Passage: Equatable, Sendable {
        let edition: String
        let line: String
        let text: String
        let language: String
    }

    public var passage: Passage? {
        line.map { Passage(edition: script.edition, line: $0.id, text: $0.text, language: $0.language) }
    }

    /// "Line 3 of 40": on a page with no words, the lines read so far.
    public var progress: (line: Int, count: Int) {
        switch stop {
        case .line(let index): return (index + 1, script.lines.count)
        case .page: return ((script.line(before: stop) ?? -1) + 1, script.lines.count)
        }
    }

    /// What the view follows on this page: the panel being read, else the whole page. In the breath before a turn that is
    /// the whole page already, and so it is in a pause that waits for Play. A call or a sheet over the pages ends by
    /// itself, so the panel stays.
    public func following(page id: String) -> PanelFollowing.Wish {
        let page = script.page(of: stop)
        guard hasBegun, script.pages.indices.contains(page), script.pages[page].id == id else { return .nothing }
        guard phase != .breathing, holds.isSubset(of: [.interruption, .covered]), let place = line?.place else {
            return .wholePage
        }
        return .panel(place)
    }

    /// The recordings still to be heard, the line under way first. None in a pause, which may last: nothing is fetched for
    /// it until the voice goes on. None either in an edition without recordings.
    public var recordingsAhead: [URL] {
        guard isPlaying, let next = window(from: stop).first else { return [] }
        return script.lines[next...].compactMap(\.clip)
    }

    // From the page shown: a reading that waits at the end of a page is already on the next page's first line.
    public var canGoToNextPage: Bool { isActive && turnsFrom + 1 < script.pages.count }
    public var canGoToPreviousPage: Bool { isActive && turnsFrom > 0 }
    /// Aside, the voice counts from its own page.
    private var turnsFrom: Int { isAside ? script.page(of: stop) : shownPage }

    // MARK: Starting and stopping

    /// Starts on the page shown, or on the line with this id. When neither the page nor any after it has words, from the
    /// book's first words.
    public mutating func start(_ script: NarrationScript, page: Int, line id: String? = nil) -> [Command] {
        guard !script.lines.isEmpty, script.pages.indices.contains(page), let here = script.start(of: page) else { return [] }
        open(script, page: page)
        if let chosen = id.flatMap(script.position(ofLine:)) { return begin(.line(chosen)) }
        var first = here
        if case .page = here, script.line(after: here) == nil { first = .line(0) }
        return begin(first)
    }

    /// Comes back to a reading that was on when the app was ended: on its line, and quiet until Play. Nothing comes back
    /// when the reader shows another page than the reading had, or the line is gone. In the breath before a turn the
    /// reading is on the next page's first line already. In a column the kept page follows the finger and the voice need
    /// not (`fromAnyPage`): there it comes back on whatever page, and Play brings its own into sight.
    public mutating func comeBack(to id: String, in script: NarrationScript, page: Int, fromAnyPage: Bool = false) {
        guard !isActive, script.pages.indices.contains(page), let line = script.position(ofLine: id),
              fromAnyPage || script.lines[line].page == page || script.start(of: page + 1) == .line(line) else { return }
        open(script, page: page)
        holds = [.person]
        _ = rest(on: .line(line), turns: false)
        waitsElsewhere = fromAnyPage && script.lines[line].page != page
    }

    /// Waits on the first line of the page shown, quietly, until Play. Where no words follow there is nothing to wait
    /// for.
    public mutating func makeReady(_ script: NarrationScript, page: Int) {
        guard !isActive, script.pages.indices.contains(page), let here = script.start(of: page) else { return }
        if case .page = here, script.line(after: here) == nil { return }
        open(script, page: page)
        isReady = true
        holds = [.person]
        _ = rest(on: here, turns: false)
    }

    private mutating func open(_ script: NarrationScript, page: Int) {
        self.script = script
        isActive = true
        isReady = false
        holds = []
        sleep = .off
        shownPage = page
        isAside = false
        isScrolling = false
        waitsElsewhere = false
    }

    public mutating func close() -> [Command] {
        end(.stop)
    }

    // MARK: Play and pause

    public mutating func play() -> [Command] {
        guard isActive, !holds.isEmpty else { return [] }
        holds = []
        return goOn()
    }

    public mutating func pause(_ reason: Hold = .person) -> [Command] {
        guard isActive else { return [] }
        let wasPlaying = holds.isEmpty
        holds.insert(reason)
        return wasPlaying ? quieten() : []
    }

    /// A hold that ends on its own is over. When the system does not say to go on after an interruption, the reading
    /// waits for the person.
    public mutating func release(_ reason: Hold, goesOn: Bool = true) -> [Command] {
        guard isActive, holds.remove(reason) != nil else { return [] }
        if !goesOn { holds.insert(.person) }
        return holds.isEmpty ? goOn() : []
    }

    /// The system's audio service restarted and the line under way is lost: wait for the person on that line.
    public mutating func audioLost() -> [Command] {
        guard isActive else { return [] }
        holds.insert(.person)
        phase = .ready
        token += 1
        return [.silence]
    }

    // MARK: Moving

    /// The person chose this line in the transcript: the voice goes on from there, also out of a pause.
    public mutating func read(from id: String) -> [Command] {
        guard isActive, let line = script.position(ofLine: id) else { return [] }
        holds = []
        return [.silence] + begin(.line(line))
    }

    /// Past the last line the reading ends while it plays, as the voice itself would.
    public mutating func nextLine() -> [Command] {
        guard isActive else { return [] }
        endVoiceOverHold()
        guard let next = script.line(after: stop) else { return isPlaying ? end(.finish) : [] }
        return move(to: .line(next))
    }

    /// On the first line, that line again.
    public mutating func previousLine() -> [Command] {
        guard isActive else { return [] }
        endVoiceOverHold()
        return move(to: script.line(before: stop).map { .line($0) } ?? stop)
    }

    public mutating func nextPage() -> [Command] {
        guard isActive else { return [] }
        endVoiceOverHold()
        guard let next = script.start(of: turnsFrom + 1) else { return isPlaying ? end(.finish) : [] }
        return move(to: next)
    }

    public mutating func previousPage() -> [Command] {
        guard isActive, let previous = script.start(of: max(0, turnsFrom - 1)) else { return [] }
        endVoiceOverHold()
        return move(to: previous)
    }

    /// The reader shows this page. The reading's own turns come back here too and change nothing. The voice stays with
    /// its line when the page was only `scrolled` to: `settled` says whether it goes along. So it does when a tap at the
    /// side or a key `goesOn` by a part of a screen and comes back to the voice's own page. `line` is where the person
    /// looks, when that is not the page's beginning.
    public mutating func pageShown(_ page: Int, scrolled: Bool = false, goesOn: Bool = false,
                                   line id: String? = nil) -> [Command] {
        guard isActive, page != shownPage, let first = start(of: page, line: id) else { return [] }
        let isOwn = page == script.page(of: stop)
        let keepsLine = !isReady && (scrolled || goesOn && isAside && isOwn)
        shownPage = page
        waitsElsewhere = false
        isScrolling = scrolled
        waits = 0
        isAside = keepsLine && !isOwn
        return keepsLine ? [] : move(to: first, settles: true)
    }

    /// The person has let the column come to rest with this page at the reading line and with these in sight. Once the
    /// voice's own page is not among them any more, the reading goes along, to the line the person looks at. One that is
    /// only ready waits there, as quiet as before. `reader` is the page the reader is on by the time this is heard: where
    /// the voice has just turned to another one, the column is on its way there.
    public mutating func settled(on page: Int, inSight: Range<Int>, reader: Int? = nil,
                                 line id: String? = nil) -> [Command] {
        isScrolling = false
        guard isActive, page == reader ?? page, let first = start(of: page, line: id) else { return [] }
        let own = script.page(of: stop)
        guard isReady || (isAside || page != shownPage) && page != own && !inSight.contains(own) else { return [] }
        shownPage = page
        isAside = false
        return first == stop ? [] : move(to: first, settles: true)
    }

    private func start(of page: Int, line id: String?) -> Stop? {
        guard let first = script.start(of: page) else { return nil }
        guard let line = id.flatMap(script.position(ofLine:)), script.lines[line].page == page else { return first }
        return .line(line)
    }

    /// The book's words changed under the reading: another edition, sound effects switched, or a refreshed publication.
    /// The voice keeps its line, whatever page is shown.
    public mutating func replace(_ new: NarrationScript) -> [Command] {
        guard isActive, new != script else { return [] }
        guard !new.lines.isEmpty, let same = new.stop(matching: stop, in: script) else { return end(.stop) }
        let old = script
        let spoken = passage
        let changesEdition = new.edition != old.edition
        let ownPage = old.pages[old.page(of: stop)].id
        script = new
        stop = same
        shownPage = new.position(ofPage: shownPage, in: old)
        // Where its page is gone the voice is on another one, which has to come into sight.
        let page = new.page(of: same)
        isAside = isAside && page != shownPage && new.pages[page].id == ownPage
        if changesEdition {
            holds.insert(.edition)
        } else if let spoken, spoken == passage, phase == .speaking {
            // The line under way is unchanged: it is read on, uncut, whatever changed around it.
            return isPlaying ? [.prepare(window(from: same))] : []
        }
        return [.silence] + (isPlaying ? begin(same) : rest(on: same, turns: !waitsElsewhere))
    }

    // MARK: Speed and the sleep timer

    public mutating func setSpeed(_ speed: NarrationSpeed) -> [Command] {
        guard speed != self.speed else { return [] }
        self.speed = speed
        return isActive ? [.rate(speed)] : []
    }

    public mutating func setSleep(_ choice: NarrationSleepTimer.Choice, now: Date) {
        guard isActive else { return }
        sleep = NarrationSleepTimer(choice, now: now)
    }

    // MARK: What the player answers

    public mutating func lineFinished(_ answer: Int, now: Date) -> [Command] {
        guard isPlaying, answer == token, phase == .speaking else { return [] }
        return pass(now: now)
    }

    public mutating func waitFinished(_ answer: Int, now: Date) -> [Command] {
        guard isPlaying, answer == token else { return [] }
        switch phase {
        case .breathing:
            if let wait = waitForTheColumn() { return wait }
            guard let next = script.stop(after: stop) else { return end(.finish) }
            return begin(next)
        case .settling:
            guard case .line(let index) = stop else { return begin(stop) }
            return speak(index)
        case .resting:
            if let wait = waitForTheColumn() { return wait }
            return pass(now: now)
        case .ready, .speaking:
            return []
        }
    }

    /// The line has no recording and the device has no voice for its language. A book the cast reads goes on with the
    /// next line; otherwise the reading ends and says what is missing.
    public mutating func voiceMissing(_ answer: Int, now: Date) -> [Command] {
        guard isActive, answer == token, phase == .speaking, let line else { return [] }
        guard script.hasRecordings else { return end(.stop) + [.report(.noVoice(language: line.language))] }
        guard isPlaying else {
            guard let next = script.stop(after: stop) else { return end(.stop) }
            return rest(on: next)
        }
        return pass(now: now)
    }

    /// The device would not play anything. The reading waits on its line.
    public mutating func audioFailed(_ answer: Int) -> [Command] {
        guard isActive, answer == token else { return [] }
        return audioLost() + [.report(.noAudio)]
    }

    // MARK: Steps

    /// Reaching a skip button with VoiceOver is what paused the reading, so pressing it reads on from where it lands.
    /// A pause of the person's own stays.
    private mutating func endVoiceOverHold() {
        if holds == [.voiceOver] { holds = [] }
    }

    /// The current line or restful page is over: the sleep timer, the next line, the breath before a turn, or the end.
    private mutating func pass(now: Date) -> [Command] {
        guard let next = script.stop(after: stop) else { return phase == .speaking ? breathe() : end(.finish) }
        let endsPage = script.page(of: next) != script.page(of: stop)
        if sleep.isDue(now: now, endsPage: endsPage) {
            sleep = .off
            holds.insert(.sleepTimer)
            return [.silence] + rest(on: next, turns: false)
        }
        return endsPage && phase == .speaking ? breathe() : begin(next)
    }

    /// The person has scrolled away from the voice's page and is still scrolling. A turn to its next page would take the
    /// column out of their hand, so the page waits: where they stop says what is read next.
    private mutating func waitForTheColumn() -> [Command]? {
        guard isAside, isScrolling, waits < Self.mostWaits,
              script.stop(after: stop).map(script.page(of:)) != shownPage else { return nil }
        waits += 1
        token += 1
        return [.wait(seconds: Self.breath, token: token)]
    }

    private mutating func breathe() -> [Command] {
        phase = .breathing
        token += 1
        return [.wait(seconds: Self.breath, token: token)]
    }

    /// Reads on from a stop, turning to its page first.
    private mutating func begin(_ next: Stop, settles: Bool = false) -> [Command] {
        isReady = false
        take(next)
        let turns = turn(to: script.page(of: next))
        let prepares = [Command.prepare(window(from: next))]
        switch next {
        case .line(let index):
            guard settles || !turns.isEmpty else { return prepares + speak(index) }
            phase = .settling
            token += 1
            return turns + prepares + [.wait(seconds: Self.settle, token: token)]
        case .page:
            phase = .resting
            token += 1
            return turns + prepares + [.wait(seconds: Self.rest, token: token)]
        }
    }

    private mutating func speak(_ index: Int) -> [Command] {
        phase = .speaking
        token += 1
        return [.speak(line: index, token: token)]
    }

    private mutating func move(to next: Stop, settles: Bool = false) -> [Command] {
        [.silence] + (isPlaying ? begin(next, settles: settles) : rest(on: next))
    }

    /// Waits on a stop, quietly, until Play.
    private mutating func rest(on next: Stop, turns: Bool = true) -> [Command] {
        take(next)
        phase = .ready
        token += 1
        return turns ? turn(to: script.page(of: next)) : []
    }

    /// On another page than before the voice needs that page in sight.
    private mutating func take(_ next: Stop) {
        if script.page(of: next) != script.page(of: stop) { isAside = false }
        stop = next
    }

    private mutating func turn(to page: Int) -> [Command] {
        guard !isAside, page != shownPage else { return [] }
        shownPage = page
        waitsElsewhere = false
        return [.turn(page: page)]
    }

    private mutating func quieten() -> [Command] {
        switch phase {
        case .speaking:
            return [.hold]
        case .breathing:
            // The page's last line is read, so Play goes on with the next page.
            return [.silence] + rest(on: script.stop(after: stop) ?? stop, turns: false)
        case .ready, .settling, .resting:
            return [.silence] + rest(on: stop, turns: false)
        }
    }

    private mutating func goOn() -> [Command] {
        phase == .speaking ? [.resume] : begin(stop)
    }

    private mutating func end(_ command: Command) -> [Command] {
        guard isActive else { return [] }
        self = NarrationQueue(speed: speed, token: token + 1)
        return [command]
    }

    private init(speed: NarrationSpeed, token: Int) {
        self.speed = speed
        self.token = token
    }

    private func window(from stop: Stop) -> [Int] {
        let first: Int?
        if case .line(let index) = stop { first = index } else { first = script.line(after: stop) }
        guard let first else { return [] }
        return Array(first..<min(first + Self.linesAhead + 1, script.lines.count))
    }
}

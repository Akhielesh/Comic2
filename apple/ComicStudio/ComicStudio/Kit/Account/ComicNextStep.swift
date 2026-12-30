import Foundation

/// What waits for the person in a comic, as the Studio saves it (`shared/comic/workspaceActivity.ts`).
public enum ComicAttention: String, Codable, Sendable {
    case approval, question, credit, plan, style, interrupted
    case renderFailed = "render_failed"
}

/// The one step a comic's card offers. It only ever opens a place in the Studio, so it can never start something that
/// costs. The words and the places are the web's (`shared/comic/stage.ts`, `components/comicstudio/home/homeModel.ts`).
public struct ComicNextStep: Sendable, Equatable {
    /// "Review the plan".
    public let label: String
    /// Where in the comic it opens; nil opens the comic as it was left.
    public let task: StudioPath.Task?

    /// "Next: review the plan", as the card shows it.
    public var words: String { "Next: " + label.prefix(1).lowercased() + label.dropFirst() }

    /// Where it leads, for VoiceOver.
    public var hint: String {
        switch task {
        case .conversation: return "Opens the comic at the conversation."
        case .share: return "Opens the comic’s Share sheet."
        case .bench: return "Opens the comic’s handmade book."
        case .premiere: return "Opens the comic’s premiere."
        case nil: return "Opens it in the studio."
        case .some(let tab): return "Opens the comic’s \(tab.rawValue.capitalized) tab."
        }
    }
}

/// How one of the person's comics opens to be read.
public enum ComicReading: Sendable, Equatable {
    case published(URL)
    case studio
}

extension MyComic {
    /// What the card offers next; nil when nothing is known to wait, or when the Studio names a step this version does
    /// not know. A series or a collection has no steps of its own.
    public var nextStep: ComicNextStep? {
        guard set == nil else { return nil }
        guard let stage else { return attention?.nextStep }
        // A page that failed, or a question, comes before the stage's own step, unless that step is itself a wait.
        if !ComicStage.waits.contains(stage.next) {
            if attention == .question { return attention?.nextStep }
            if attention == .renderFailed, stage.next != "review_failed", stage.hasFailedPage(isWorking: isWorking) {
                return ComicNextStep(label: "Review the drawing problem", task: .pages)
            }
        }
        // What was asked before the comic came out waits for nobody.
        if stage.isPublished, stage.next == "answer_director" { return nil }
        return stage.nextStep
    }

    /// Where it can be read: its public page once it is published, the Studio's own reader while it is private and has a
    /// page to show. Nil before the first page is drawn, for a series or a collection, and for a handmade book still on
    /// the bench, which is read there.
    public var reading: ComicReading? {
        if let link { return .published(link) }
        guard set == nil, (pagesDrawn ?? 0) > 0, stage?.nextStep?.task != .bench else { return nil }
        return .studio
    }

    /// Whether Read is offered beside the next step: "Next: read and publish" is a Read already, and opens the same place.
    public var showsRead: Bool {
        guard let reading else { return false }
        return !(reading == .studio && nextStep?.task == .read)
    }

    /// The Studio page that opens it on one of its steps.
    public func studioPath(on task: StudioPath.Task?) -> String {
        studioPath + (task.map { "&task=" + $0.rawValue } ?? "")
    }
}

extension ComicAttention {
    /// The step for a comic whose stage is not saved.
    fileprivate var nextStep: ComicNextStep {
        switch self {
        case .approval: return ComicNextStep(label: "Review the estimate", task: .conversation)
        case .question: return ComicNextStep(label: "Answer the Director", task: .conversation)
        case .credit: return ComicNextStep(label: "See how to keep drawing", task: .conversation)
        case .plan: return ComicNextStep(label: "Review the plan", task: .conversation)
        case .style: return ComicNextStep(label: "Choose a look", task: .conversation)
        case .interrupted: return ComicNextStep(label: "Resume the draft", task: .conversation)
        // Without a stage nothing says which drawing failed.
        case .renderFailed: return ComicNextStep(label: "Review the drawing problem", task: nil)
        }
    }
}

extension ComicStage {
    /// The stage's own waits: the conversation shows these first, so nothing else that waits takes their place.
    fileprivate static let waits: Set<String> = [
        "review_estimate", "review_work_plan", "resume_work_plan", "answer_director", "top_up", "follow_planning",
        "resume_draft"
    ]

    /// Whether a page's drawing failed, by the stage's own counts: what waits says only that some drawing did, and that
    /// may be a cover or a look, which are not on the Pages tab.
    fileprivate func hasFailedPage(isWorking: Bool) -> Bool {
        guard stage == .draw || stage == .publish else { return false }
        return failed > 0 || redrawFailed > 0 || (!isWorking && drawn > current + outOfDate + redrawing)
    }

    fileprivate var nextStep: ComicNextStep? {
        func step(_ label: String, _ task: StudioPath.Task) -> ComicNextStep { ComicNextStep(label: label, task: task) }
        switch next {
        case "review_estimate": return step("Review the estimate", .conversation)
        case "review_work_plan": return step("Review the plan of work", .conversation)
        case "resume_work_plan": return step("Resume the plan of work", .conversation)
        case "answer_director": return step("Answer the Director", .conversation)
        // Never who pays or what it costs: the Studio says that, with the ways on.
        case "top_up": return step("See how to keep drawing", .conversation)
        case "resume_draft": return step("Resume the draft", .conversation)
        case "tell_story": return step("Tell the Director your idea", .conversation)
        case "follow_planning": return step("Follow the Director", .conversation)
        case "choose_look": return step("Choose a look", .style)
        case "pick_look": return step("Pick a look", .style)
        case "plan_pages": return step("Plan the pages", .pages)
        case "plan_rest": return step("Plan the rest", .pages)
        case "review_plan": return step("Review the plan", .pages)
        case "watch_drawing": return step("Watch the pages draw", .pages)
        case "review_withheld":
            return withheld > 0 ? step("Review " + Self.plural(withheld, "withheld page"), .pages) : nil
        case "review_failed":
            // A redraw that failed keeps its earlier picture: it is a failed redraw, not a failed page.
            if failed > 0 { return step("Review " + Self.plural(failed + redrawFailed, "failed page"), .pages) }
            return redrawFailed > 0 ? step("Review " + Self.plural(redrawFailed, "failed redraw"), .pages) : nil
        case "draw_pages": return step("Draw the pages", .pages)
        case "draw_rest": return step("Draw the rest", .pages)
        case "publish": return step("Read and publish", .read)
        case "update_published": return step("Publish your changes", .share)
        case "see_paused": return step("See why it is paused", .share)
        // A handmade book's steps, in the bench's words.
        case "add_photos": return step("Add the book’s pages", .bench)
        case "read_book": return step("Read the book", .bench)
        case "check_words": return step("Check the words", .bench)
        case "see_cast": return step("See the cast and look", .bench)
        case "make_storyboard": return step("Make the storyboard", .bench)
        case "review_storyboard": return step("Review the storyboard", .bench)
        case "draw_book": return step(drawn > 0 ? "Draw the rest" : "Draw page 1 first", .bench)
        // "read" too: nothing is left to do, and the card itself opens the comic.
        default: return nil
        }
    }
}

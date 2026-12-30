import Foundation
import XCTest
@testable import ComicKit

final class MyComicTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)

    private func stage(_ stage: String, done: String, pages: Int = 0, planned: Int = 0, drawn: Int = 0,
                       current: Int? = nil, extra: String = "", next: String) -> ComicStage? {
        let json = """
        {"v":1,"stage":"\(stage)","done":[\(done)],"pages":\(pages),"planned":\(planned),"drawn":\(drawn),
         "current":\(current ?? drawn),"outOfDate":0,"drawing":0,"withheld":0,"failed":0,"looks":0,"paused":false,
         "next":"\(next)"\(extra)}
        """
        return try? JSONDecoder().decode(ComicStage.self, from: Data(json.utf8))
    }

    func testStagesReadInTheWebsWords() throws {
        let story = try XCTUnwrap(stage("story", done: "", next: "tell_story"))
        XCTAssertEqual([story.word, story.progress], ["Story", "No story yet"])
        let bench = try XCTUnwrap(stage("story", done: "", next: "add_photos"))
        XCTAssertEqual(bench.progress, "No photos yet")
        let style = try XCTUnwrap(stage("style", done: #""story""#, next: "choose_look"))
        XCTAssertEqual([style.word, style.progress], ["Style", "Not chosen yet"])
        let plan = try XCTUnwrap(stage("plan", done: #""story","style""#, pages: 8, planned: 3, next: "plan_rest"))
        XCTAssertEqual([plan.word, plan.progress], ["Planning", "3 of 8 pages planned"])
        let planning = try XCTUnwrap(stage("plan", done: #""story","style""#, next: "follow_planning"))
        XCTAssertEqual(planning.progress, "The Director is planning")
        let ready = try XCTUnwrap(stage("publish", done: #""story","style","plan","draw""#, pages: 1, planned: 1,
                                        drawn: 1, next: "publish"))
        XCTAssertEqual([ready.word, ready.progress], ["Ready to publish", "1 page drawn"])
        let published = try XCTUnwrap(stage("publish", done: #""story","style","plan","draw","publish""#, pages: 6,
                                            planned: 6, drawn: 6, current: 4,
                                            extra: #","redrawing":1,"redrawFailed":1"#, next: "watch_drawing"))
        XCTAssertEqual(published.word, "Published")
        XCTAssertEqual(published.progress, "4 of 6 pages drawn · 1 redrawing · 1 redraw failed")
        let kept = try JSONDecoder().decode(ComicStage.self, from: JSONEncoder().encode(published))
        XCTAssertEqual(kept, published)
    }

    func testAStageThatDoesNotHoldTogetherIsNotShown() {
        XCTAssertNil(stage("draw", done: #""story""#, next: "draw_rest"), "the current step is the first unfinished one")
        XCTAssertNil(stage("draw", done: #""story","style","plan""#, pages: 4, planned: 4, drawn: 5, next: "draw_rest"))
        XCTAssertNil(stage("publish", done: #""story","style","plan","draw""#, pages: 4, planned: 4, drawn: 2,
                           next: "publish"))
        XCTAssertNil(stage("inking", done: "", next: "tell_story"))
    }

    func testSeriesAndCollectionsReadInTheWebsWords() throws {
        func words(_ json: String) -> [String]? {
            (try? JSONDecoder().decode(ComicSet.self, from: Data(json.utf8))).map { [$0.word, $0.progress] }
        }
        XCTAssertEqual(words(#"{"kind":"series","count":3,"wrapper":"zine","family":true}"#), ["Series", "3 issues"])
        XCTAssertEqual(words(#"{"kind":"series","count":1}"#), ["Series", "1 issue"])
        XCTAssertEqual(words(#"{"kind":"collection","count":4,"wrapper":"magazine"}"#), ["Magazine", "4 stories"])
        XCTAssertEqual(words(#"{"kind":"collection","count":1,"family":true}"#), ["Family shelf", "1 story"])
        XCTAssertEqual(words(#"{"kind":"collection","count":2,"wrapper":"scroll"}"#), ["Collection", "2 stories"])
        XCTAssertNil(words(#"{"kind":"shelf","count":2}"#))
        XCTAssertNil(words(#"{"kind":"series","count":101}"#))
        let set = try JSONDecoder().decode(ComicSet.self, from: Data(#"{"kind":"collection","count":4}"#.utf8))
        let comic = MyComic(id: "a", name: "A", updatedAt: now, isPublic: true, pages: 0, drawn: 0, set: set)
        XCTAssertEqual(comic.spokenLabel, "A. Collection, 4 stories.")
        let kept = try JSONDecoder().decode(MyComic.self, from: JSONEncoder().encode(comic))
        XCTAssertEqual(kept, comic)
    }

    func testListingWordsWithoutAStage() {
        func comic(pages: Int?, drawn: Int?) -> MyComic {
            MyComic(id: "a", name: "A", updatedAt: now, pages: pages, drawn: drawn)
        }
        XCTAssertEqual(comic(pages: 0, drawn: 0).progress, "No pages planned yet")
        XCTAssertEqual(comic(pages: 5, drawn: 2).progress, "2 of 5 pages drawn")
        XCTAssertEqual(comic(pages: 5, drawn: 9).progress, "All 5 pages drawn")
        XCTAssertNil(comic(pages: nil, drawn: nil).progress)
    }

    func testEditedWords() {
        let minute: TimeInterval = 60, day: TimeInterval = 86_400
        let cases: [(TimeInterval, String)] = [
            (-500, "edited just now"), (20, "edited just now"), (minute, "edited 1 minute ago"),
            (3 * minute, "edited 3 minutes ago"), (2 * 3600, "edited 2 hours ago"), (day, "edited yesterday"),
            (3 * day, "edited 3 days ago"), (8 * day, "edited last week"), (20 * day, "edited 2 weeks ago"),
            (40 * day, "edited last month"), (100 * day, "edited 3 months ago"), (400 * day, "edited last year"),
            (800 * day, "edited 2 years ago")
        ]
        for (age, words) in cases {
            let comic = MyComic(id: "a", name: "A", updatedAt: now.addingTimeInterval(-age))
            XCTAssertEqual(comic.edited(now: now), words)
        }
    }

    func testOrderAndRefreshRule() {
        let old = MyComic(id: "a", name: "Old", updatedAt: now.addingTimeInterval(-900), needsYou: true)
        let new = MyComic(id: "b", name: "New", updatedAt: now)
        let mid = MyComic(id: "c", name: "Mid", updatedAt: now.addingTimeInterval(-60))
        XCTAssertEqual(MyComic.ordered([mid, new, old]).map(\.id), ["a", "b", "c"])
        XCTAssertTrue(MyComicsRefresh.isDue(lastRead: nil, now: now))
        XCTAssertFalse(MyComicsRefresh.isDue(lastRead: now.addingTimeInterval(-20), now: now))
        XCTAssertTrue(MyComicsRefresh.isDue(lastRead: now.addingTimeInterval(-31), now: now))
        XCTAssertTrue(MyComicsRefresh.isDue(lastRead: now.addingTimeInterval(60), now: now), "the clock was set back")
    }

    // MARK: The next step

    private let everyStep = #""story","style","plan","draw","publish""#

    private func drawing(_ next: String, done: String = #""story","style","plan""#, current: Int? = nil,
                         extra: String = "") -> ComicStage? {
        stage("draw", done: done, pages: 6, planned: 6, drawn: 3, current: current, extra: extra, next: next)
    }

    private func comic(_ stage: ComicStage?, _ attention: ComicAttention? = nil, isWorking: Bool = false) -> MyComic {
        MyComic(id: "a", name: "A", updatedAt: now, stage: stage, needsYou: attention != nil, attention: attention,
                isWorking: isWorking)
    }

    func testEveryStepOfTheStudiosHasItsWordsAndItsPlace() throws {
        let places: [(StudioPath.Task, [String: String])] = [
            (.conversation, [
                "review_estimate": "Review the estimate", "review_work_plan": "Review the plan of work",
                "resume_work_plan": "Resume the plan of work", "answer_director": "Answer the Director",
                "top_up": "See how to keep drawing", "resume_draft": "Resume the draft",
                "tell_story": "Tell the Director your idea", "follow_planning": "Follow the Director"
            ]),
            (.style, ["choose_look": "Choose a look", "pick_look": "Pick a look"]),
            (.pages, [
                "plan_pages": "Plan the pages", "plan_rest": "Plan the rest", "review_plan": "Review the plan",
                "watch_drawing": "Watch the pages draw", "draw_pages": "Draw the pages", "draw_rest": "Draw the rest"
            ]),
            (.read, ["publish": "Read and publish"]),
            (.share, ["update_published": "Publish your changes", "see_paused": "See why it is paused"]),
            (.bench, [
                "add_photos": "Add the book’s pages", "read_book": "Read the book", "check_words": "Check the words",
                "see_cast": "See the cast and look", "make_storyboard": "Make the storyboard",
                "review_storyboard": "Review the storyboard", "draw_book": "Draw the rest"
            ])
        ]
        for (task, steps) in places {
            for (next, label) in steps {
                let step = comic(try XCTUnwrap(drawing(next))).nextStep
                XCTAssertEqual(step, ComicNextStep(label: label, task: task), next)
            }
        }
        XCTAssertNil(comic(drawing("read")).nextStep, "nothing is left to do")
        XCTAssertNil(comic(drawing("colour_the_sky")).nextStep, "a step this version does not know has no button")
        let first = stage("draw", done: #""story","style","plan""#, pages: 6, planned: 6, next: "draw_book")
        XCTAssertEqual(comic(first).nextStep?.label, "Draw page 1 first")
    }

    func testStepsThatCountPagesSayHowMany() {
        func label(_ next: String, _ counts: String) -> String? {
            let json = """
            {"v":1,"stage":"draw","done":["story","style","plan"],"pages":6,"planned":6,"drawn":2,"current":0,
             "outOfDate":0,"drawing":0,"looks":0,"paused":false,"next":"\(next)",\(counts)}
            """
            return comic(try? JSONDecoder().decode(ComicStage.self, from: Data(json.utf8))).nextStep?.label
        }
        XCTAssertEqual(label("review_withheld", #""withheld":1,"failed":0"#), "Review 1 withheld page")
        XCTAssertEqual(label("review_failed", #""withheld":0,"failed":2,"redrawFailed":1"#), "Review 3 failed pages")
        XCTAssertEqual(label("review_failed", #""withheld":0,"failed":0,"redrawFailed":1"#), "Review 1 failed redraw")
        XCTAssertNil(label("review_failed", #""withheld":0,"failed":0"#), "never a count of none")
        XCTAssertNil(label("review_withheld", #""withheld":0,"failed":0"#))
    }

    func testWhatWaitsLeadsOnlyWhereTheStageDoesNotSayIt() {
        XCTAssertEqual(comic(drawing("draw_rest"), .question).nextStep?.label, "Answer the Director")
        XCTAssertEqual(comic(drawing("review_estimate"), .question).nextStep?.label, "Review the estimate")
        XCTAssertEqual(comic(drawing("draw_rest"), .approval).nextStep?.label, "Draw the rest")
        XCTAssertEqual(comic(drawing("draw_rest"), .renderFailed).nextStep?.label, "Draw the rest",
                       "a cover or a look that failed is not on the Pages tab")
        let failed = ComicNextStep(label: "Review the drawing problem", task: .pages)
        XCTAssertEqual(comic(drawing("draw_rest", current: 2), .renderFailed).nextStep, failed)
        XCTAssertEqual(comic(drawing("draw_rest", current: 2), .renderFailed, isWorking: true).nextStep?.label,
                       "Draw the rest", "a page may still be drawing")
        XCTAssertEqual(comic(drawing("draw_rest", current: 2, extra: #","redrawFailed":1"#), .renderFailed,
                             isWorking: true).nextStep, failed)
    }

    func testAComicWithoutAStageOffersWhatWaits() throws {
        XCTAssertEqual(comic(nil, .plan).nextStep, ComicNextStep(label: "Review the plan", task: .conversation))
        XCTAssertEqual(comic(nil, .credit).nextStep?.label, "See how to keep drawing")
        XCTAssertEqual(comic(nil, .renderFailed).nextStep, ComicNextStep(label: "Review the drawing problem", task: nil))
        XCTAssertNil(comic(nil).nextStep)
        let set = try JSONDecoder().decode(ComicSet.self, from: Data(#"{"kind":"series","count":2}"#.utf8))
        XCTAssertNil(MyComic(id: "a", name: "A", updatedAt: now, set: set, attention: .plan).nextStep)
        let published = stage("publish", done: everyStep, pages: 4, planned: 4, drawn: 4, next: "answer_director")
        XCTAssertNil(comic(published).nextStep, "a question from before the comic came out waits for nobody")
    }

    func testAStepSaysWhatItIsAndWhereItOpens() throws {
        let id = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"
        let comic = MyComic(id: id, name: "A", updatedAt: now)
        XCTAssertEqual(comic.studioPath(on: .pages), "/?view=studio&id=\(id)&task=pages")
        XCTAssertEqual(comic.studioPath(on: nil), comic.studioPath)
        XCTAssertEqual(StudioPath(comic.studioPath(on: .pages))?.string, comic.studioPath(on: .pages))
        XCTAssertEqual(ComicNextStep(label: "Review the plan", task: .pages).words, "Next: review the plan")
        XCTAssertEqual(ComicNextStep(label: "", task: .pages).hint, "Opens the comic’s Pages tab.")
        XCTAssertEqual(ComicNextStep(label: "", task: .conversation).hint, "Opens the comic at the conversation.")
        for task in StudioPath.Task.allCases.map(Optional.some) + [nil] {
            XCTAssertTrue(ComicNextStep(label: "", task: task).hint.hasPrefix("Opens "))
        }
    }

    // MARK: Marks, links and the filter

    func testTheFiveMarks() throws {
        XCTAssertEqual(try XCTUnwrap(drawing("draw_rest")).marks, [.done, .done, .done, .current, .ahead])
        XCTAssertEqual(stage("story", done: "", next: "tell_story")?.marks, [.current, .ahead, .ahead, .ahead, .ahead])
        let published = stage("publish", done: everyStep, pages: 4, planned: 4, drawn: 4, next: "read")
        XCTAssertEqual(published?.marks, Array(repeating: .done, count: 5))
    }

    func testOnlyAPublishedComicHasALink() throws {
        let slug = "AbCdEfGhIjKlMnOp1"
        func link(_ slug: String?, isPublic: Bool = true, set: ComicSet? = nil) -> String? {
            MyComic(id: "a", name: "A", updatedAt: now, isPublic: isPublic, slug: slug, set: set).link?.absoluteString
        }
        XCTAssertEqual(link(slug), "https://comics.dreamstreamstudio.ai/c/" + slug)
        XCTAssertNil(link(slug, isPublic: false), "what an unpublished comic still carries is not a link")
        XCTAssertNil(link(nil))
        XCTAssertNil(link("../account"))
        let set = try JSONDecoder().decode(ComicSet.self, from: Data(#"{"kind":"series","count":2}"#.utf8))
        XCTAssertNil(link(slug, set: set))
    }

    func testSharingStartsInTheStudioOnceSomethingIsDrawn() {
        func canStart(drawn: Int?, slug: String? = nil) -> Bool {
            MyComic(id: "a", name: "A", updatedAt: now, isPublic: slug != nil, slug: slug, pages: 4, drawn: drawn)
                .canStartSharing
        }
        XCTAssertTrue(canStart(drawn: 1))
        XCTAssertFalse(canStart(drawn: 0))
        XCTAssertFalse(canStart(drawn: nil))
        XCTAssertFalse(canStart(drawn: 4, slug: "AbCdEfGhIjKlMnOp1"), "its link is offered instead")
    }

    func testWhatTheMenuOffersInItsOrder() throws {
        let out = MyComic(id: "a", name: "A", updatedAt: now, isPublic: true, slug: "AbCdEfGhIjKlMnOp1", pages: 4, drawn: 4)
        XCTAssertEqual(out.choices(opensWindows: true, mayBeDeleted: true),
                       [.read, .open, .openInNewWindow, .keepOffline, .shareLink, .copyLink, .delete])
        XCTAssertEqual(out.choices(opensWindows: false, mayBeDeleted: false),
                       [.read, .open, .keepOffline, .shareLink, .copyLink], "An iPhone has one window for the app.")
        XCTAssertEqual(out.choices(opensWindows: true, mayBeDeleted: true, isBeingDeleted: true), [])

        let mine = MyComic(id: "a", name: "A", updatedAt: now, pages: 4, drawn: 2)
        XCTAssertEqual(mine.choices(opensWindows: true, mayBeDeleted: true), [.read, .open, .startSharing, .delete])
        let begun = MyComic(id: "a", name: "A", updatedAt: now)
        XCTAssertEqual(begun.choices(opensWindows: true, mayBeDeleted: true), [.open, .delete])
    }

    func testOnlyAComicThatIsOutInTheOpenIsKeptOffline() throws {
        let slug = "AbCdEfGhIjKlMnOp1"
        func offers(_ comic: MyComic) -> Bool {
            let choices = comic.choices(opensWindows: true, mayBeDeleted: false)
            XCTAssertEqual(choices.contains(.keepOffline), choices.contains(.openInNewWindow), "Both go by the link.")
            return choices.contains(.keepOffline)
        }
        XCTAssertTrue(offers(MyComic(id: "a", name: "A", updatedAt: now, isPublic: true, slug: slug)))
        XCTAssertFalse(offers(MyComic(id: "a", name: "A", updatedAt: now, slug: slug)), "It is private again.")
        // The server calls a comic public only while everybody can find it; one with an unlisted link is published all
        // the same.
        let unlisted = MyComic(id: "a", name: "A", updatedAt: now, slug: slug, pages: 4, drawn: 4,
                               stage: stage("publish", done: everyStep, pages: 4, planned: 4, drawn: 4, next: "read"))
        XCTAssertFalse(offers(unlisted))
        let set = try JSONDecoder().decode(ComicSet.self, from: Data(#"{"kind":"series","count":2}"#.utf8))
        XCTAssertFalse(offers(MyComic(id: "a", name: "A", updatedAt: now, isPublic: true, slug: slug, set: set)))
    }

    func testWhichComicsCanBeDeleted() throws {
        func comic(set: ComicSet? = nil, isIssue: Bool? = false, needsYou: Bool = false, isWorking: Bool = false) -> MyComic {
            MyComic(id: "a", name: "A", updatedAt: now, set: set, isIssue: isIssue, needsYou: needsYou, isWorking: isWorking)
        }
        XCTAssertTrue(comic().canBeDeleted)
        XCTAssertTrue(comic(needsYou: true).canBeDeleted)
        XCTAssertFalse(comic(isWorking: true).canBeDeleted)
        XCTAssertFalse(comic(needsYou: true, isWorking: true).canBeDeleted)
        XCTAssertFalse(comic(isIssue: true).canBeDeleted, "The Studio takes an issue out of its series first.")
        XCTAssertFalse(comic(isIssue: nil).canBeDeleted, "Nobody knows whether it is one.")
        for kind in ["series", "collection"] {
            let set = try JSONDecoder().decode(ComicSet.self, from: Data(#"{"kind":"\#(kind)","count":0}"#.utf8))
            XCTAssertFalse(comic(set: set).canBeDeleted, kind)
        }
    }

    func testTheTabCountsWhatNeedsThePerson() {
        let comics = [true, false, true].map { MyComic(id: "a", name: "A", updatedAt: now, needsYou: $0) }
        XCTAssertEqual(MyComic.needingYou(comics), 2)
        XCTAssertEqual(MyComic.needingYou([]), 0)
    }

    func testTheFilterSortsComicsByWhatTheyNeed() throws {
        let set = try JSONDecoder().decode(ComicSet.self, from: Data(#"{"kind":"series","count":2}"#.utf8))
        let published = stage("publish", done: everyStep, pages: 4, planned: 4, drawn: 4, next: "read")
        let comics = [
            MyComic(id: "waiting", name: "", updatedAt: now, stage: drawing("draw_rest"), needsYou: true),
            MyComic(id: "out", name: "", updatedAt: now, isPublic: true, stage: published),
            MyComic(id: "unlisted", name: "", updatedAt: now, stage: published),
            MyComic(id: "old", name: "", updatedAt: now),
            MyComic(id: "series", name: "", updatedAt: now, set: set)
        ]
        func shown(_ filter: MyComicsFilter) -> [String] { comics.filter(filter.includes).map(\.id) }
        XCTAssertEqual(shown(.all), comics.map(\.id))
        XCTAssertEqual(shown(.needsYou), ["waiting"])
        XCTAssertEqual(shown(.inProgress), ["waiting", "old"])
        XCTAssertEqual(shown(.published), ["out", "unlisted"])
        XCTAssertFalse(MyComicsFilter.all.isOffered(count: 5))
        XCTAssertTrue(MyComicsFilter.all.isOffered(count: 6))
        XCTAssertTrue(MyComicsFilter.published.isOffered(count: 0), "one that is on can always be turned off")
    }

    func testAFilterGoesOnOnlyForWhoChoseIt() {
        XCTAssertEqual(MyComicsFilter.needsYou.kept(by: "mira", for: "mira"), .needsYou)
        XCTAssertEqual(MyComicsFilter.needsYou.kept(by: "mira", for: "jun"), .all)
        XCTAssertEqual(MyComicsFilter.needsYou.kept(by: "", for: "jun"), .all)
    }

    func testAListKeptByAnEarlierVersionStillReads() throws {
        let kept = #"{"id":"a","name":"A","updatedAt":0,"isPublic":true,"needsYou":true,"isWorking":false}"#
        let comic = try JSONDecoder().decode(MyComic.self, from: Data(kept.utf8))
        XCTAssertTrue(comic.needsYou)
        XCTAssertNil(comic.slug)
        XCTAssertNil(comic.attention)
        XCTAssertFalse(comic.canBeDeleted, "It says nothing of a series, so the app does not offer it.")
    }
}

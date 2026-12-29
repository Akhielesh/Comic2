import Foundation
import XCTest
@testable import ComicKit

/// The words of Delete my account, held to the web's own files, and the word that confirms it.
final class DeletionWordsTests: XCTestCase {
    private let day = "January 9, 2027"

    /// The web app beside this one. The two are one repository, so the test reads its source as it is now.
    private func web(_ path: String) throws -> String {
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .appendingPathComponent("../../../../dreamstreamcomicstudio").standardizedFileURL
        return try String(contentsOf: root.appendingPathComponent(path), encoding: .utf8)
    }

    private func part(of source: String, from start: String, to end: String) throws -> String {
        let first = try XCTUnwrap(source.range(of: start), "\(start) is not there any more")
        let last = try XCTUnwrap(source.range(of: end, range: first.upperBound..<source.endIndex))
        return String(source[first.lowerBound..<last.lowerBound])
    }

    /// Every quoted text in a piece of the web's source, in its order and with its values filled in.
    private func texts(in source: String, _ values: [String: String]) throws -> [String] {
        let quoted = try NSRegularExpression(pattern: "'([^'\\n]*)'|`([^`]*)`")
        let found = quoted.matches(in: source, range: NSRange(source.startIndex..., in: source)).compactMap { match in
            (Range(match.range(at: 1), in: source) ?? Range(match.range(at: 2), in: source)).map { String(source[$0]) }
        }
        return found.map { text in
            values.reduce(text) { $0.replacingOccurrences(of: "${" + $1.key + "}", with: $1.value) }
        }
    }

    /// `deletionCopy` in its three parts: the lines only some accounts need, a young creator's words, the others' words.
    private func webCopy() throws -> (also: String, young: String, others: String) {
        let copy = try part(of: web("shared/accountDeletion.ts"), from: "export function deletionCopy", to: "\n}\n")
        let also = try part(of: copy, from: "const also", to: "\n  if (young) {\n")
        let young = try part(of: copy, from: "\n  if (young) {\n", to: "\n  }\n")
        let start = try XCTUnwrap(copy.range(of: young)).upperBound
        return (also, young, String(copy[start...]))
    }

    /// The texts of one field of the words the web returns.
    private func field(_ name: String, in words: String) throws -> [String] {
        let value = try NSRegularExpression(pattern: "\\n +\(name): ('[^'\\n]*'|`[^`]*`|\\[[^\\]]*\\])")
        let found = value.matches(in: words, range: NSRange(words.startIndex..., in: words))
        XCTAssertLessThanOrEqual(found.count, 1, name)
        guard let match = found.first, let range = Range(match.range(at: 1), in: words) else { return [] }
        return try texts(in: String(words[range]), [
            "purgeDate": day, "DELETION_CONFIRM_WORD": DeletionWords.confirmWord,
            "DELETION_GRACE_DAYS": String(AccountDeletion.graceDays)
        ])
    }

    private func lines(_ words: DeletionWords) -> [String] {
        [words.askFirst, words.atOnce, words.goesLead, words.grace, words.kept].compactMap { $0 } + words.goes
    }

    func testEveryLineIsTheWebsForWhoReadsIt() throws {
        let copy = try webCopy()
        for (isYoung, webs) in [(true, copy.young), (false, copy.others)] {
            let ours = DeletionWords(isYoung: isYoung, day: day)
            let who = isYoung ? "young" : "others"
            XCTAssertEqual([ours.askFirst].compactMap { $0 }, try field("askFirst", in: webs), who)
            XCTAssertEqual([ours.atOnce], try field("atOnce", in: webs), who)
            XCTAssertEqual([ours.goesLead], try field("goesLead", in: webs), who)
            XCTAssertEqual(ours.goes, try field("goes", in: webs), who)
            XCTAssertEqual([ours.grace], try field("grace", in: webs), who)
            XCTAssertEqual([ours.kept], try field("kept", in: webs), who)
            XCTAssertEqual([DeletionWords.confirmLabel], try field("confirmLabel", in: webs), who)
            XCTAssertEqual([DeletionWords.confirm], try field("confirm", in: webs), who)
            // The sheet's title is its row's, and its other button is Cancel. The web says nothing besides.
            XCTAssertEqual(try field("title", in: webs) + field("keep", in: webs),
                           ["Delete your account?", "Keep my account"])
            XCTAssertEqual(try texts(in: webs, [:]).count, lines(ours).count + 4, who)
        }
    }

    func testTheLinesOnlySomeAccountsNeedAreTheWebsForWhoReadsThem() throws {
        func line(_ isYoung: Bool, _ details: DeletionDetails) throws -> String {
            let goes = DeletionWords(isYoung: isYoung, day: day, details: details).goes
            XCTAssertEqual(goes.count, 5)
            return try XCTUnwrap(goes.last)
        }
        for isYoung in [true, false] {
            XCTAssertEqual(try line(isYoung, DeletionDetails(nurseries: 1)),
                           "The Stream Studio nursery you own closes for everyone in it.")
            XCTAssertEqual(try line(isYoung, DeletionDetails(nurseries: 3)),
                           "The 3 Stream Studio nurseries you own close for everyone in them.")
        }
        // As the web's source has them: young before the others, and one before many.
        XCTAssertEqual(try texts(in: webCopy().also, ["details.nurseries": "3", "classic": "2"]), [
            try line(true, DeletionDetails(hasPlan: true)), try line(false, DeletionDetails(hasPlan: true)),
            try line(true, DeletionDetails(nurseries: 1)), try line(true, DeletionDetails(nurseries: 3)),
            try line(true, DeletionDetails(classicComics: 1)), try line(true, DeletionDetails(classicComics: 2)),
            try line(false, DeletionDetails(classicComics: 1)), try line(false, DeletionDetails(classicComics: 2))
        ])
        XCTAssertEqual(try line(true, DeletionDetails(hasPlan: true)),
                       "Your plan stops. Nobody is charged for it again.")
        XCTAssertEqual(try line(true, DeletionDetails(classicComics: 1)),
                       "Your old comic that anyone could read stays private, even if you keep your account.")
        XCTAssertEqual(try line(false, DeletionDetails(classicComics: 1)),
                       "Your classic comic that anyone with the link can read becomes private for good, "
                       + "even if you keep your account.")
    }

    func testTheRuleAndTheReasonsAreTheWebs() throws {
        let shared = try web("shared/accountDeletion.ts")
        XCTAssertTrue(shared.contains("DELETION_GRACE_DAYS = \(AccountDeletion.graceDays);"))
        XCTAssertTrue(shared.contains("DELETION_CONFIRM_WORD = '\(DeletionWords.confirmWord)';"))
        XCTAssertTrue(shared.contains("typed.normalize('NFKC').trim().toUpperCase() === DELETION_CONFIRM_WORD"))

        let said = try texts(in: web("components/account/DeleteAccount.tsx"),
                             ["SUPPORT_EMAIL": SupportMail.address, "date": day])
        XCTAssertTrue(said.contains(DeletionProblem.unreachable.message))
        for (problem, reason) in [(DeletionProblem.notConfirmed, "Type DELETE to confirm."),
                                  (.notAvailable, "Deleting an account isn’t available here yet. Write to "
                                    + "support@dreamstreamstudio.ai and we’ll do it for you.")] {
            XCTAssertTrue(said.contains(reason), reason)
            XCTAssertEqual(problem.message, "Your account wasn’t deleted. " + reason)
        }
        let notice = AccountDeletion(state: .scheduled, purgeAfter: ServerDate.read("2027-01-09T12:00:00Z"))
            .signedOutNotice
        XCTAssertEqual(notice, "Your account is set to be deleted. Sign back in before January 9, 2027 to keep it.")
        XCTAssertTrue(said.contains("Your account is set to be deleted"))
        XCTAssertTrue(said.contains("Sign back in before \(day) to keep it."))
    }

    func testAYoungCreatorIsAskedToFetchAGrownUpFirst() {
        XCTAssertEqual(DeletionWords(isYoung: true, day: day).askFirst, "Ask a grown-up before you do this.")
        XCTAssertNil(DeletionWords(isYoung: false, day: day).askFirst)
    }

    func testOnlyTheLinesThatApplyAreSaid() {
        for isYoung in [false, true] {
            XCTAssertEqual(DeletionWords(isYoung: isYoung, day: day).goes.count, 4)
            let all = DeletionDetails(hasPlan: true, nurseries: 1, classicComics: 1)
            let words = DeletionWords(isYoung: isYoung, day: day, details: all)
            XCTAssertEqual(words.goes.count, 7)
            XCTAssertEqual(words.goes[5], "The Stream Studio nursery you own closes for everyone in it.")
            XCTAssertTrue(words.grace.contains(day))
        }
        let nursery = DeletionWords(isYoung: false, day: day, details: DeletionDetails(nurseries: 1))
        XCTAssertEqual(nursery.goes.count, 5)
    }

    func testNoWordsHaveAnAmountInThem() {
        let all = DeletionDetails(hasPlan: true, nurseries: 2, classicComics: 2)
        let problems: [DeletionProblem] = [.notConfirmed, .notAvailable, .tooManyTries, .unreachable, .unknown]
        let said = lines(DeletionWords(isYoung: false, day: day, details: all))
            + lines(DeletionWords(isYoung: true, day: day, details: all)) + problems.map(\.message)
        for line in said {
            XCTAssertNil(line.range(of: #"[$¢€£¥₹]|\bcents?\b|\bdollars?\b"#, options: [.regularExpression, .caseInsensitive]),
                         line)
        }
    }

    // MARK: The typed word

    func testTheWordCountsInAnyCaseAndWidth() {
        for typed in ["DELETE", "  delete ", "Delete", "ＤＥＬＥＴＥ", "ｄｅｌｅｔｅ", "\u{3000}ＤＥＬＥＴＥ\u{3000}",
                      "\u{A0}delete\u{FEFF}", "\tDELETE\r\n"] {
            XCTAssertTrue(DeletionWords.isConfirmed(typed), typed.debugDescription)
        }
    }

    func testNothingElseConfirms() {
        // The last three are not spaces to the web and the server, which would refuse them.
        for typed in ["", " ", "DELET", "DELETE ME", "D E L E T E", "DELETED", "ＤＥＬＥＴ", "削除", "DÉLETE",
                      "DELETE\u{200B}", "\u{85}DELETE", "DELETE\u{0}"] {
            XCTAssertFalse(DeletionWords.isConfirmed(typed), typed.debugDescription)
        }
    }

    // MARK: The day

    func testTheDayIsTheUTCDayEverywhere() throws {
        XCTAssertEqual(AccountDeletion.day(try XCTUnwrap(ServerDate.read("2027-01-09T23:30:00.000Z"))), "January 9, 2027")
        XCTAssertEqual(AccountDeletion.day(try XCTUnwrap(ServerDate.read("2027-01-10T00:30:00.000Z"))), "January 10, 2027")
        let asked = try XCTUnwrap(ServerDate.read("2026-12-10T12:00:00.000Z"))
        XCTAssertEqual(AccountDeletion.day(askedAt: asked), "January 9, 2027")
    }

    func testTheNoticeSaysOnlyWhatIsKnown() {
        XCTAssertEqual(AccountDeletion(state: .purging, purgeAfter: Date()).signedOutNotice,
                       "Your account is being deleted.")
        XCTAssertEqual(AccountDeletion.uncertainNotice(day: day),
                       "Your account may be set to be deleted. Sign back in before January 9, 2027 to find out, "
                       + "and to keep it.")
    }

    // MARK: Details

    func testDetailsAreReadOneAtATime() throws {
        func read(_ json: String) throws -> DeletionDetails {
            try JSONDecoder().decode(DeletionDetails.self, from: Data(json.utf8))
        }
        XCTAssertEqual(try read(#"{"paidPlan":true,"nurseries":2,"classicPublic":3}"#),
                       DeletionDetails(hasPlan: true, nurseries: 2, classicComics: 3))
        XCTAssertEqual(try read(#"{"paidPlan":"yes","nurseries":2.7}"#), DeletionDetails(nurseries: 2))
        XCTAssertEqual(try read(#"{"paidPlan":null,"nurseries":-1,"classicPublic":"3"}"#), DeletionDetails())
        XCTAssertEqual(try read(#"{"nurseries":1e300}"#).nurseries, 1_000_000)
    }
}

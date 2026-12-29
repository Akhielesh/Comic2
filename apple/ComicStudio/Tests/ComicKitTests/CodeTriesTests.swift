import XCTest
@testable import ComicKit

/// When a two-step code is sent: by itself at the sixth digit, and never again once it was refused.
final class CodeTriesTests: XCTestCase {
    func testTheSixthDigitSendsTheCodeOnce() {
        var tries = CodeTries()
        XCTAssertFalse(tries.sendsByItself(""))
        XCTAssertFalse(tries.sendsByItself("12345"))
        XCTAssertTrue(tries.sendsByItself("123456"))
        XCTAssertFalse(tries.sendsByItself("1234567"))
        XCTAssertFalse(tries.sendsByItself("12345a"))
        tries.sending("123456")
        XCTAssertFalse(tries.sendsByItself("123456"), "once, whatever came of it")
        XCTAssertTrue(tries.sendsByItself("654321"))
    }

    func testRefusedDigitsAreNotSentAgain() {
        var tries = CodeTries()
        tries.sending("123456")
        tries.wasRefused()
        tries.sending("654321")
        XCTAssertTrue(tries.isRefused("123456"))
        XCTAssertFalse(tries.sendsByItself("123456"), "typed again later, too")
        XCTAssertFalse(tries.isRefused("654321"), "no answer yet")
    }

    func testDigitsNobodyAnsweredAboutWaitForThePerson() {
        var tries = CodeTries()
        tries.sending("123456") // The connection dropped.
        XCTAssertFalse(tries.sendsByItself("123456"))
        XCTAssertFalse(tries.isRefused("123456"), "Verify may send them again.")
    }

    func testARefusalWithNothingSentChangesNothing() {
        var tries = CodeTries()
        tries.wasRefused()
        XCTAssertEqual(tries, CodeTries())
    }

    func testAWholeCode() {
        XCTAssertTrue(SignInForm.isWholeCode("000000"))
        for not in ["", "00000", "0000000", "00 000", "٠٠٠٠٠٠"] { XCTAssertFalse(SignInForm.isWholeCode(not), not) }
    }
}

import XCTest

/// The work on Night Market as the server tells of it, for the line over the tabs and the notice over the reader.
enum RunScript {
    static let hello = "event: hello\ndata: {\"rev\":41}\n\n"

    static func drawn(_ page: String, revision: Int = 42) -> String {
        """
        event: ops
        data: {"rev":\(revision),"ops":[{"op":"render","target":{"kind":"page","id":"\(page)"},"patch":{"status":"ready"}}]}


        """
    }

    static let done = "event: done\ndata: {\"rev\":44,\"spentUsd\":0}\n\n"

    static func stream(_ pieces: [String], ending: String = "close") -> [String: Any] {
        ["status": 200, "pieces": pieces.map { ["text": $0] }, "ending": ending]
    }

    /// The last two pages come this long after the app came to listen, and with them the end.
    static func ends(after seconds: Int) -> [String: Any] {
        ["status": 200, "pieces": [
            ["text": hello],
            ["afterMs": seconds * 1_000, "text": drawn("p3") + drawn("p4", revision: 43) + done] as [String: Any]
        ]]
    }

    /// The studio while it draws a comic of four pages, two of them done.
    static let drawingPage = """
    <!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>Studio</title>
    <style>body { font: 17px -apple-system, sans-serif; margin: 24px; padding-top: 120px; }</style></head>
    <body><p id="run">Starting</p><script>
    let next = 0;
    const ask = (type, fields) =>
      window.webkit.messageHandlers.dsBridge.postMessage({ ...fields, v: 1, id: 'r' + (next += 1), type });
    (async () => {
      let words = 'no bridge';
      try {
        await ask('bridge.hello', { version: 2, actions: ['bridge.hello', 'nav.state', 'run.state'] });
        await ask('nav.state', { canGoBack: false, modalOpen: false });
        const answer = await ask('run.state', { comicId: '\(AccountScenario.marketID)', runId: 'card-1', kind: 'pages',
          state: 'progress', done: 2, total: 4, needsYou: false });
        words = answer.status;
      } catch (error) {}
      document.getElementById('run').textContent = 'Drawing: ' + words;
    })();
    </script></body></html>
    """

    /// The studio with nothing under way, which says where it was opened.
    static let quietPage = """
    <!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>Studio</title>
    <style>body { font: 17px -apple-system, sans-serif; margin: 24px; padding-top: 120px; }</style></head>
    <body><p id="place"></p><script>
    document.getElementById('place').textContent = 'The studio is at ' + location.href;
    </script></body></html>
    """
}

extension XCTestCase {
    /// Somebody signed in, whose comics are `comics` and whose work on Night Market is told by `attaches`, one for each
    /// time the app comes to listen.
    @MainActor
    func launchWithRuns(_ comics: [[String: Any]], attaches: [[String: Any]], page: String = RunScript.drawingPage,
                        environment: [String: String] = [:], arguments: [String] = []) throws -> XCUIApplication {
        let attach: [String: Any] = ["method": "POST", "host": "dreamstreamstudio.ai",
                                     "path": "/api/comic/projects/\(AccountScenario.marketID)/stream", "steps": attaches]
        return launchApp(environment: [
            "COMIC_UI_TEST_SCENARIO": try AccountScenario.json(comics + [attach]),
            AccountScenario.accountKey: "signedIn", "COMIC_UI_TEST_ON_DEVICE": "[]", "COMIC_UI_TEST_STUDIO_PAGE": page
        ].merging(environment) { $1 }, arguments: arguments)
    }

    /// The notice over the reader, once the work has ended. The end is scripted to come well after the reader is open.
    @MainActor
    func waitForRunNotice(_ words: String, in app: XCUIApplication, file: StaticString = #filePath,
                          line: UInt = #line) -> XCUIElement {
        let notice = app.descendants(matching: .any).matching(identifier: "run.notice").first
        XCTAssertTrue(notice.waitToExist(timeout: 180), "The end should show over the reader.\n" + app.debugDescription,
                      file: file, line: line)
        XCTAssertEqual(notice.label, words, file: file, line: line)
        return notice
    }

    /// The audit for the notice alone: the page under it has its own. That its words grow is measured at AX5 instead.
    @MainActor
    func auditRunNotice(in app: XCUIApplication) throws {
        try auditAccessibility(of: app) { issue in
            issue.element?.identifier.hasPrefix("run.notice") != true || issue.auditType == .dynamicType
        }
    }

    @MainActor
    func closeStudio(_ app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        let close = app.buttons["workspace.close"]
        XCTAssertTrue(close.waitToExist(timeout: 20), file: file, line: line)
        close.tap()
        waitForDismissal(of: close, file: file, line: line)
    }
}

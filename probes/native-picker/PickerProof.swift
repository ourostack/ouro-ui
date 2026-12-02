import XCTest

final class PickerProof: XCTestCase {
    enum ProofError: Error {
        case pageUnavailable
    }

    func capture(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    func pickerTrigger(_ safari: XCUIApplication, _ web: XCUIElement) throws -> XCUIElement {
        let react = web.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "React")).firstMatch
        if react.waitForExistence(timeout: 30) { return react }
        let lost = web.staticTexts.matching(NSPredicate(format: "label CONTAINS[c] %@", "network connection was")).firstMatch
        guard lost.exists else {
            XCTFail("The picker did not load: \(safari.debugDescription)")
            throw ProofError.pageUnavailable
        }
        capture("Safari lost the local connection")
        print("Safari lost the local connection; refreshing the page once before testing the picker.")
        let refresh = safari.buttons["ReloadButton"]
        guard refresh.waitForExistence(timeout: 10) else {
            XCTFail("Safari has no refresh button after losing the local connection: \(safari.debugDescription)")
            throw ProofError.pageUnavailable
        }
        refresh.tap()
        guard react.waitForExistence(timeout: 30) else {
            XCTFail("The picker did not load after refreshing: \(safari.debugDescription)")
            throw ProofError.pageUnavailable
        }
        return react
    }

    func runPickerProof(full: Bool) throws {
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        safari.activate()
        let web = safari.webViews.firstMatch
        XCTAssertTrue(web.waitForExistence(timeout: 30), safari.debugDescription)
        func named(_ label: String) -> XCUIElement {
            web.descendants(matching: .any).matching(NSPredicate(format: "label == %@", label)).firstMatch
        }
        let react = try pickerTrigger(safari, web)
        react.tap()
        let tone = named("Skin tone: Default")
        XCTAssertTrue(tone.waitForExistence(timeout: 15), safari.debugDescription)
        capture("Picker open")
        tone.tap()
        let light = named("Light")
        let openedAtCenter = light.waitForExistence(timeout: 10)
        if !openedAtCenter {
            capture("Tone button center did not open")
            tone.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.2)).tap()
        }
        XCTAssertTrue(openedAtCenter, "The accessibility-frame center did not open skin tones")
        XCTAssertTrue(light.waitForExistence(timeout: 10), safari.debugDescription)
        capture("Tones open at top")
        light.tap()
        let selected = named("Skin tone: Light")
        XCTAssertTrue(selected.waitForExistence(timeout: 15), safari.debugDescription)
        selected.tap()
        XCTAssertTrue(light.waitForExistence(timeout: 15), safari.debugDescription)
        capture("Light tone selected")
        if full {
            let grid = named("think")
            XCTAssertTrue(grid.waitForExistence(timeout: 15), safari.debugDescription)
            XCTAssertTrue(grid.isHittable, safari.debugDescription)
            let start = grid.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
            let end = start.withOffset(CGVector(dx: 0, dy: -65))
            start.press(forDuration: 0.1, thenDragTo: end)
            XCTAssertTrue(named("star").isHittable, safari.debugDescription)
            capture("Scrolled grid with tones")
        }
    }

    func testFullPickerTonesAndScrolling() throws {
        try runPickerProof(full: true)
    }

    func testSmallPickerTones() throws {
        try runPickerProof(full: false)
    }

    func testSheetSearchCategoriesAndTones() throws {
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        safari.activate()
        let web = safari.webViews.firstMatch
        XCTAssertTrue(web.waitForExistence(timeout: 30), safari.debugDescription)
        func named(_ label: String) -> XCUIElement {
            web.descendants(matching: .any).matching(NSPredicate(format: "label == %@", label)).firstMatch
        }
        let react = try pickerTrigger(safari, web)
        react.tap()
        let tone = named("Skin tone: Default")
        XCTAssertTrue(tone.waitForExistence(timeout: 15), safari.debugDescription)
        XCTAssertTrue(named("Food").exists, safari.debugDescription)
        capture("Sheet with categories")

        tone.tap()
        let light = named("Light")
        XCTAssertTrue(light.waitForExistence(timeout: 15), safari.debugDescription)
        capture("Sheet tone choices")
        light.tap()
        XCTAssertTrue(named("Skin tone: Light").waitForExistence(timeout: 15), safari.debugDescription)
        capture("Sheet light tone selected")

        let categories = named("Categories")
        XCTAssertTrue(categories.waitForExistence(timeout: 15), safari.debugDescription)
        func category(_ label: String) -> XCUIElement {
            categories.descendants(matching: .any).matching(NSPredicate(format: "label == %@", label)).firstMatch
        }
        let food = category("Food")
        let reactions = category("Reactions")
        XCTAssertTrue(food.waitForExistence(timeout: 15), safari.debugDescription)
        XCTAssertTrue(reactions.waitForExistence(timeout: 15), safari.debugDescription)
        XCTAssertGreaterThan(food.frame.minX, reactions.frame.minX)
        food.tap()
        XCTAssertTrue(named("coffee").waitForExistence(timeout: 15), safari.debugDescription)
        capture("Sheet category jump")
        reactions.tap()
        let grid = named("think")
        XCTAssertTrue(grid.waitForExistence(timeout: 15), safari.debugDescription)
        let start = grid.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        start.press(forDuration: 0.1, thenDragTo: start.withOffset(CGVector(dx: 0, dy: -65)))
        capture("Sheet grid swiped")

        let search = web.searchFields.firstMatch
        XCTAssertTrue(search.waitForExistence(timeout: 15), safari.debugDescription)
        search.tap()
        XCTAssertTrue(safari.keyboards.firstMatch.waitForExistence(timeout: 15), safari.debugDescription)
        search.typeText("thumb")
        XCTAssertTrue(named("thumbs up").waitForExistence(timeout: 15), safari.debugDescription)
        capture("Sheet search results with keyboard")
        search.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 5) + "zzzz")
        XCTAssertTrue(named("No emoji found").waitForExistence(timeout: 15), safari.debugDescription)
        capture("Sheet empty search with keyboard")
    }

    func testSkinToneAccessibilityDiagnostics() throws {
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        safari.activate()
        let web = safari.webViews.firstMatch
        XCTAssertTrue(web.waitForExistence(timeout: 30), safari.debugDescription)
        func named(_ label: String) -> XCUIElement {
            web.descendants(matching: .any).matching(NSPredicate(format: "label == %@", label)).firstMatch
        }
        let react = try pickerTrigger(safari, web)
        react.tap()
        let next = named("Next diagnostic")
        XCTAssertTrue(next.waitForExistence(timeout: 15), safari.debugDescription)
        let variants = ["baseline", "no-touch-target", "clip", "no-pseudos", "square", "no-scale", "no-glyph"]
        for (index, variant) in variants.enumerated() {
            if index > 0 {
                next.tap()
                if !named("Skin tone: Default").exists { react.tap() }
            }
            let tone = named("Skin tone: Default")
            XCTAssertTrue(tone.waitForExistence(timeout: 15), safari.debugDescription)
            print("DIAGNOSTIC \(variant) before=\(tone.frame)")
            tone.tap()
            let choice = named("Default")
            let opened = choice.waitForExistence(timeout: 3)
            print("DIAGNOSTIC \(variant) after=\(tone.frame) opened=\(opened)")
            capture("Diagnostic \(variant)")
            if opened { choice.tap() }
        }
    }
}

import XCTest

final class PickerProof: XCTestCase {
    func capture(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    func testComboboxWithSoftwareKeyboard() throws {
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        safari.activate()
        let web = safari.webViews.firstMatch
        XCTAssertTrue(web.waitForExistence(timeout: 30), safari.debugDescription)
        let trigger = web.otherElements.matching(NSPredicate(format: "label == %@", "Herbs")).element(boundBy: 1)
        XCTAssertTrue(trigger.waitForExistence(timeout: 30), safari.debugDescription)
        capture("Rest")
        trigger.tap()

        let input = web.textFields.matching(NSPredicate(format: "label CONTAINS %@", "Herbs")).firstMatch
        XCTAssertTrue(input.waitForExistence(timeout: 15), safari.debugDescription)
        input.tap()
        XCTAssertTrue(safari.keyboards.firstMatch.waitForExistence(timeout: 15), safari.debugDescription)
        input.typeText("mi")
        let query = expectation(for: NSPredicate(format: "value CONTAINS %@", "mi"), evaluatedWith: input)
        wait(for: [query], timeout: 15)
        let clearSearch = web.buttons["Clear search"]
        XCTAssertTrue(clearSearch.waitForExistence(timeout: 15), safari.debugDescription)
        let clearSelections = web.buttons["Clear all selections"]
        XCTAssertTrue(clearSelections.waitForExistence(timeout: 15), safari.debugDescription)
        capture("Search and selection actions with keyboard")

        clearSearch.tap()
        let empty = expectation(for: NSPredicate(format: "NOT value CONTAINS %@", "mi"), evaluatedWith: input)
        wait(for: [empty], timeout: 15)
        XCTAssertTrue(clearSelections.exists, safari.debugDescription)
        XCTAssertTrue(safari.keyboards.firstMatch.exists, safari.debugDescription)
        capture("Search cleared selections retained")

        input.tap()
        input.typeText("mi")
        let restored = expectation(for: NSPredicate(format: "value CONTAINS %@", "mi"), evaluatedWith: input)
        wait(for: [restored], timeout: 15)
        clearSelections.tap()
        XCTAssertTrue(clearSelections.waitForNonExistence(timeout: 15), safari.debugDescription)
        XCTAssertTrue((input.value as? String ?? "").contains("mi"), safari.debugDescription)
        XCTAssertTrue(safari.keyboards.firstMatch.exists, safari.debugDescription)
        capture("Selections cleared search retained")

        let mint = web.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "Mint")).firstMatch
        XCTAssertTrue(mint.waitForExistence(timeout: 15), safari.debugDescription)
        mint.tap()
        let done = web.buttons["Done"]
        XCTAssertTrue(done.waitForExistence(timeout: 15), safari.debugDescription)
        done.tap()
        let removeMint = web.buttons["Remove Mint"]
        XCTAssertTrue(removeMint.waitForExistence(timeout: 15), safari.debugDescription)
        XCTAssertFalse(web.buttons["Remove Basil"].exists, safari.debugDescription)
        capture("Mint selected and sheet closed")
    }

    func testCustomTagWithSoftwareKeyboard() throws {
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        safari.activate()
        let web = safari.webViews.firstMatch
        XCTAssertTrue(web.waitForExistence(timeout: 30), safari.debugDescription)
        let trigger = web.otherElements.matching(NSPredicate(format: "label == %@", "Tags")).element(boundBy: 1)
        XCTAssertTrue(trigger.waitForExistence(timeout: 30), safari.debugDescription)
        trigger.tap()
        let input = web.textFields.matching(NSPredicate(format: "label CONTAINS %@", "Tags")).firstMatch
        XCTAssertTrue(input.waitForExistence(timeout: 15), safari.debugDescription)
        input.tap()
        XCTAssertTrue(safari.keyboards.firstMatch.waitForExistence(timeout: 15), safari.debugDescription)
        input.typeText("Picnic")
        let option = web.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "Add as a new tag")).firstMatch
        XCTAssertTrue(option.waitForExistence(timeout: 15), safari.debugDescription)
        capture("Custom tag before selection")
        option.tap()
        let done = web.buttons["Done"]
        XCTAssertTrue(done.waitForExistence(timeout: 15), safari.debugDescription)
        done.tap()
        XCTAssertTrue(web.buttons["Remove Picnic"].waitForExistence(timeout: 15), safari.debugDescription)
        capture("Custom tag selected")
    }

    func testLongSelectedLabels() throws {
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        safari.activate()
        let web = safari.webViews.firstMatch
        XCTAssertTrue(web.waitForExistence(timeout: 30), safari.debugDescription)
        let trigger = web.otherElements.matching(NSPredicate(format: "label == %@", "Long picks")).element(boundBy: 1)
        XCTAssertTrue(trigger.waitForExistence(timeout: 30), safari.debugDescription)
        trigger.tap()
        let done = web.buttons["Done"]
        XCTAssertTrue(done.waitForExistence(timeout: 15), safari.debugDescription)
        XCTAssertTrue(web.buttons["Clear all selections"].exists, safari.debugDescription)
        capture("Long selected labels in sheet")
        let selected = web.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Selected:")).firstMatch
        XCTAssertTrue(selected.waitForExistence(timeout: 15), safari.debugDescription)
        selected.tap()
        let first = web.descendants(matching: .any).matching(NSPredicate(
            format: "label == %@", "Rosemary for slow-cooked vegetables and a very long recipe title"
        )).firstMatch
        XCTAssertTrue(first.waitForExistence(timeout: 15), safari.debugDescription)
        capture("Long selected labels expanded")
        XCTAssertFalse(safari.keyboards.firstMatch.exists, safari.debugDescription)
        let clear = web.buttons["Clear all selections"]
        clear.tap()
        XCTAssertTrue(clear.waitForNonExistence(timeout: 15), safari.debugDescription)
        XCTAssertFalse(safari.keyboards.firstMatch.exists, safari.debugDescription)
        capture("Selections cleared without opening the keyboard")
        done.tap()
    }
}

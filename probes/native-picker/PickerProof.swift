import XCTest

final class PickerProof: XCTestCase {
    func testNativePickers() {
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        safari.activate()
        let web = safari.webViews.firstMatch
        XCTAssertTrue(web.waitForExistence(timeout: 30), safari.debugDescription)

        let rest = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        rest.name = "Rest"
        rest.lifetime = .keepAlways
        add(rest)

        for label in ["Cook on", "Start at", "Delivery date"] {
            let field = web.descendants(matching: .any)
                .matching(NSPredicate(format: "label == %@ OR identifier == %@", label, label))
                .firstMatch
            XCTAssertTrue(field.waitForExistence(timeout: 15), safari.debugDescription)
            field.tap()
            let done = safari.buttons["Done"]
            XCTAssertTrue(done.waitForExistence(timeout: 15), safari.debugDescription)
            let screenshot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            screenshot.name = label
            screenshot.lifetime = .keepAlways
            add(screenshot)
            print("Native picker \(label):\n\(safari.debugDescription)")
            done.tap()
        }
    }
}

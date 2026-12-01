import XCTest

final class PickerProof: XCTestCase {
    func testNativePickers() {
        continueAfterFailure = false
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        safari.activate()
        let web = safari.webViews.firstMatch
        XCTAssertTrue(web.waitForExistence(timeout: 30), safari.debugDescription)

        func capture(_ name: String) {
            let screenshot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            screenshot.name = name
            screenshot.lifetime = .keepAlways
            add(screenshot)
        }
        capture("Rest")

        for label in ["Cook on", "Start at", "Delivery date"] {
            let field = web.otherElements
                .matching(NSPredicate(format: "label == %@", label))
                .firstMatch
            XCTAssertTrue(field.waitForExistence(timeout: 15), safari.debugDescription)
            let initial = field.value as? String
            XCTAssertNotNil(initial, safari.debugDescription)
            field.tap()
            let done = safari.buttons["Done"]
            XCTAssertTrue(done.waitForExistence(timeout: 15), safari.debugDescription)
            capture("\(label) open")
            print("Native picker \(label):\n\(safari.debugDescription)")

            let expected: String
            switch label {
            case "Cook on":
                let day = safari.buttons["Monday, October 12"]
                XCTAssertTrue(day.waitForExistence(timeout: 15), safari.debugDescription)
                day.tap()
                expected = "12"
            case "Start at":
                let minute = safari.pickerWheels.element(boundBy: 1)
                XCTAssertTrue(minute.waitForExistence(timeout: 15), safari.debugDescription)
                minute.adjust(toPickerWheelValue: "35 minutes")
                expected = "35"
            default:
                let day = safari.buttons["Friday, March 13"]
                XCTAssertTrue(day.waitForExistence(timeout: 15), safari.debugDescription)
                day.tap()
                expected = "13"
            }
            capture("\(label) selected")
            done.tap()
            XCTAssertTrue(done.waitForNonExistence(timeout: 15), safari.debugDescription)
            let changed = expectation(for: NSPredicate(format: "value CONTAINS %@", expected), evaluatedWith: field)
            wait(for: [changed], timeout: 15)
            XCTAssertNotEqual(field.value as? String, initial, safari.debugDescription)
            capture("\(label) dismissed")

            field.tap()
            XCTAssertTrue(done.waitForExistence(timeout: 15), safari.debugDescription)
            XCTAssertTrue((field.value as? String)?.contains(expected) == true, safari.debugDescription)
            done.tap()
            XCTAssertTrue(done.waitForNonExistence(timeout: 15), safari.debugDescription)
        }
    }
}

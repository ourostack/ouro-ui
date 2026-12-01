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
                minute.adjust(toPickerWheelValue: "35")
                expected = "35"
            default:
                let day = safari.buttons["Friday, March 13"]
                XCTAssertTrue(day.waitForExistence(timeout: 15), safari.debugDescription)
                day.tap()
                expected = "13"
            }
            let selected = expectation(for: NSPredicate(format: "value CONTAINS %@", expected), evaluatedWith: field)
            wait(for: [selected], timeout: 15)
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

        let delivery = web.otherElements.matching(NSPredicate(format: "label == %@", "Delivery date")).firstMatch
        delivery.tap()
        let correction = safari.buttons["Saturday, March 14"]
        XCTAssertTrue(correction.waitForExistence(timeout: 15), safari.debugDescription)
        correction.tap()
        safari.buttons["Done"].tap()
        let corrected = expectation(for: NSPredicate(format: "value CONTAINS %@", "14"), evaluatedWith: delivery)
        wait(for: [corrected], timeout: 15)
        capture("Delivery date corrected")

        let cook = web.otherElements.matching(NSPredicate(format: "label == %@", "Cook on")).firstMatch
        cook.tap()
        let continueDate = safari.buttons["Tuesday, October 13"]
        XCTAssertTrue(continueDate.waitForExistence(timeout: 15), safari.debugDescription)
        continueDate.tap()
        safari.buttons["Done"].tap()
        let continued = expectation(for: NSPredicate(format: "value CONTAINS %@", "13"), evaluatedWith: cook)
        wait(for: [continued], timeout: 15)
        capture("Continued after correction")
    }
}

import XCTest

final class PickerProof: XCTestCase {
    func capture(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    func testPickerTonesAndScrolling() throws {
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        safari.activate()
        let web = safari.webViews.firstMatch
        XCTAssertTrue(web.waitForExistence(timeout: 30), safari.debugDescription)
        let react = web.buttons["React"]
        XCTAssertTrue(react.waitForExistence(timeout: 30), safari.debugDescription)
        react.tap()
        let tone = web.buttons["Skin tone: Default"]
        XCTAssertTrue(tone.waitForExistence(timeout: 15), safari.debugDescription)
        capture("Picker open")
        tone.tap()
        let light = web.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "Light")).firstMatch
        XCTAssertTrue(light.waitForExistence(timeout: 15), safari.debugDescription)
        capture("Tones open at top")
        light.tap()
        let selected = web.buttons["Skin tone: Light"]
        XCTAssertTrue(selected.waitForExistence(timeout: 15), safari.debugDescription)
        selected.tap()
        XCTAssertTrue(light.waitForExistence(timeout: 15), safari.debugDescription)
        capture("Light tone selected")
        let grid = web.buttons["think"]
        if grid.exists {
            XCTAssertTrue(grid.isHittable, safari.debugDescription)
            let start = grid.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
            let end = start.withOffset(CGVector(dx: 0, dy: -65))
            start.press(forDuration: 0.1, thenDragTo: end)
            XCTAssertTrue(web.buttons["star"].isHittable, safari.debugDescription)
            capture("Scrolled grid with tones")
        }
    }
}

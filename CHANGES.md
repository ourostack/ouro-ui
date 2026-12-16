# Changes in this release

- Fixed: [Ouro check's squircle-paint judges a native squircle's nested layers as their own surfaces](scripts/check/check-corners.test.mts "verify:testExists(scripts/check/check-corners.test.mts::squircle-paint passes layers that nest with a native squircle and judges each as its own surface)"), so ThemePicker's chosen look, whose ring sits 4px out with its radius grown by 4px, no longer fails a site's check (#5387). A ring that doesn't nest still fails.

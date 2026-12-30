# Changes in this release

- Fixed: Ouro check's `squircle-paint` rule no longer reports [a round badge in a surface's cut-out when one blurred element inside the frame holds the whole picture](test/check-corners-in-page.test.ts "verify:testExists(test/check-corners-in-page.test.ts::checks a round badge against %s)") (#7617). Any other blurred element inside a frame is still judged with its blur.

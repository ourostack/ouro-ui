<!-- ouro-drain-status -->
Closes #7743. Someone using a keyboard now sees a focus ring on a server-rendered Composer's text box before its JavaScript has run.

Cause: the ring was drawn by something that hadn't arrived yet, while the box's own ring was already turned off. [Composer's frame draws its ring once JavaScript marks it, and the text box gave up its own from the start](registry/ouro/components/ouro/composer/composer.tsx "verify:fileLine(registry/ouro/components/ouro/composer/composer.tsx, /a server-rendered composer has no mark until it/)"). On the Nautilus page, reaching the box before then showed nothing. The text box now keeps its own ring until the frame has the mark, then hands over. The ring is in the app's `--ouro-composer-focus-stroke` colour throughout. Focus that arrived before the Composer was ready keeps its ring until it leaves, by key or by press, because the text box it started in shows one either way. The new test fails on the old code and passes on this one, for plain and rich text, in Chromium and WebKit.[^test]

With the page's JavaScript held back, Ouro check found the missing ring on `/nautilus/` before this change and not after it ([run](https://github.com/ourostack/ouro-ui/actions/runs/52909011802)).

| Before, JavaScript held back | After, JavaScript held back |
| --- | --- |
| The frame looks as it does at rest | A focus ring is drawn around the text box |

Written by the `ax-feel-real-jobs` session, whose claim lapsed; brought up to date with main and published by the session that needs it for #7669.

Live page: https://ui.ouroboros.bot/docs/composer/

Read by: READER
Caught by: Ouro check's focus-ring rule, on #7669.

[^test]: test:registry/ouro/components/ouro/composer/composer.frame-focus.test.tsx::Composer frame focus ring > draws one ring, in the app's colour, on a server-rendered text box before it hydrates and on its frame after: %o verify:testExists(registry/ouro/components/ouro/composer/composer.frame-focus.test.tsx::Composer frame focus ring > draws one ring, in the app's colour, on a server-rendered text box before it hydrates and on its frame after: %o)

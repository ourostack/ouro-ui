Fixes #7743.

**What was wrong.** The Composer hides its text box's own focus outline and draws one ring on its frame instead. The frame's ring comes from a mark that JavaScript sets, so a server-rendered Composer showed no focus ring at all until it hydrated. The Nautilus page loads each chapter's JavaScript only as the chapter nears the screen, so its message box could be reached by keyboard first. Ouro check was right to report it; it looked random because it depended on whether the chapter had hydrated when the check looked.

**The change.** The text box gives up its own outline only while the frame carries the mark. Before hydration the text box draws the ring; after it, the frame does, as before. No `:has()` is added.

**Test.** `composer.frame-focus.test.tsx` renders the Composer to HTML, focuses the text box, checks for its ring, then hydrates and checks that only the frame has one, for plain and rich.

See it: https://ui.ouroboros.bot/nautilus/ and https://ui.ouroboros.bot/docs/composer/

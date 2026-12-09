# Changes in this release

- Fixed: a [Toolbar](registry/ouro/components/ouro/toolbar/toolbar.tsx) control in a group whose label names its state, such as Mute and Unmute, keeps its element and its focus as the label changes ([test](registry/ouro/components/ouro/toolbar/toolbar.keep.test.tsx "verify:testExists(registry/ouro/components/ouro/toolbar/toolbar.keep.test.tsx::Toolbar control that renames itself > keeps a grouped control's element and focus when its label changes)")), and an icon-only control's changing label no longer makes the row measure again.

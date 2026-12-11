# Changes in this release

- Fixed: Accordion and Collapsible keep their trigger's `aria-controls` through the panel's closing transition and restore it in the same change that shows the panel again, so a screen reader doesn't lose the link while the panel is still on the page; `aria-expanded` still follows the state at once.

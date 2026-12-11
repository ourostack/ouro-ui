# Changes in this release

- Fixed: [NavigationRail keeps its partition while More's menu is open](registry/ouro/components/ouro/navigation-rail/navigation-rail.test.tsx "verify:testExists(registry/ouro/components/ouro/navigation-rail/navigation-rail.test.tsx::NavigationRail overflow > keeps More's button and items while its menu is open and the rail grows, then closes it with focus on a rail item)"), so a re-measure can no longer remove More under its open menu and drop focus to the page.

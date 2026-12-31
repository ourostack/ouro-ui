# SidebarLayout

Generated from the source beside it and installed with it, so the two match.

The shell of an app with a `Sidebar`: the sidebar beside the page from 640px up, in view while the page scrolls, and a sticky top bar with the sidebar's menu button below 640px. It renders the page's `<main>` and starts with a "Skip to content" link.

```tsx
import { SidebarLayout } from "@/components/ouro/sidebar/sidebar-layout";

<SidebarLayout
  sidebar={<Sidebar label="Main" sections={sections} currentPath={pathname} />}
  header={<TextField label="Search" hideLabel type="search" />}
>
  <Outlet />
</SidebarLayout>
```

- Use `StackedLayout` instead when the navigation is a `Navbar` across the top.

The phone menu opens once JavaScript has loaded (after hydration); the links are in the server HTML from 640px up.

Props (* is required):
- as: "div" | "main" = "main". The element around the page. Pass `"div"` when the layout renders inside a page that already has a `<main>`, since a document has one.
- bleed: boolean. Removes the padding around the page, for content that runs edge to edge (a map, a cover photo).
- children*: ReactNode. The page. It renders inside the page's `<main>`.
- className: string. Layout only: height and margins (`min-h-96`). Appearance classes warn in development.
- header: ReactNode. A bar above the page: a search field, the page's actions. From 640px up it runs across the top of the page, beside the sidebar; below, it shares the top bar with the menu button. It renders in a `<header>`, the page's banner landmark.
- ref: Ref<HTMLDivElement>. Reaches the rendered element.
- sidebar*: ReactNode. The app's `Sidebar`. It sits beside the page from 640px up, and is a menu button in the top bar below.
- skipLabel: string = "Skip to content". The text of the link that skips the sidebar, shown when it has keyboard focus.

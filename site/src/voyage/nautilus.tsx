import type { JSX } from "react";
import { Badge } from "@/registry/ouro/components/ouro/badge/badge";
import { claim } from "@/registry/ouro/lib/ouro/claims";
import { StoryWorld } from "../components/story-world";
import { NAUTILUS_PAGE } from "./copy";
import { Container } from "../components/container";

/**
 * The story's opening on /nautilus/: what it is, who Nemo is and where he comes from, and its chapters, with the ones
 * still being built marked so. It opens on its own scene, full width above the title like the home page's hero: the
 * Nautilus at the surface at sunset, the crew on deck and a diver at her hull, or under the moon in dark mode.
 */
export function StoryOpening(): JSX.Element {
  return (
    <>
    <StoryWorld scene="nautilus" />
    <section aria-labelledby="story-title" className="site-story pt-10 pb-6 lg:pt-14 lg:pb-10">
      <Container className="grid gap-10 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <p className="site-eyebrow" data-site-story-eyebrow="">
            {NAUTILUS_PAGE.eyebrow}
          </p>
          <h1 id="story-title" className="site-h1 mt-4">
            {NAUTILUS_PAGE.title}
          </h1>
          <p className="site-lede mt-5 max-w-(--measure-lede)">
            {NAUTILUS_PAGE.intro} {NAUTILUS_PAGE.parts}
          </p>
          <p className="mt-4 mb-0 max-w-[52ch] text-sm text-muted-foreground" data-site-book="">
            {NAUTILUS_PAGE.book[0]}{" "}
            {claim("1870", { source: [{ spec: "https://www.gutenberg.org/ebooks/164" }, { spec: "https://en.wikipedia.org/wiki/Twenty_Thousand_Leagues_Under_the_Seas" }], verify: [{ urlOk: "https://www.gutenberg.org/ebooks/164" }, { urlOk: "https://en.wikipedia.org/wiki/Twenty_Thousand_Leagues_Under_the_Seas" }] })} novel,{" "}
            <cite>{claim("Twenty Thousand Leagues Under the Seas", { source: { spec: "https://www.gutenberg.org/ebooks/164" }, verify: { urlOk: "https://www.gutenberg.org/ebooks/164" } })}</cite>. {NAUTILUS_PAGE.book[1]}
          </p>
        </div>
        <nav aria-label={NAUTILUS_PAGE.chaptersLabel} className="lg:col-span-5 lg:self-end">
          <ol className="m-0 grid list-none border-t border-border/70 p-0">
            {NAUTILUS_PAGE.chapters.map((chapter) => (
              <li
                key={chapter.number}
                className="site-story-chapter flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1 border-b border-border/70 py-3"
                data-site-chapter-ready={chapter.ready ? "" : undefined}
              >
                <span className="site-mono shrink-0 text-xs text-muted-foreground sm:w-24">{chapter.number}</span>
                <span className={chapter.ready ? "font-medium text-foreground" : "text-muted-foreground"}>{chapter.title}</span>
                <span className="ms-auto shrink-0">
                  {chapter.ready ? (
                    <a href={`#${chapter.id}`} className="site-quiet-link font-medium">
                      {chapter.id === "chapter-one" ? NAUTILUS_PAGE.open : NAUTILUS_PAGE.jump}
                    </a>
                  ) : (
                    <Badge tone="secondary" variant="soft">
                      {NAUTILUS_PAGE.building}
                    </Badge>
                  )}
                </span>
              </li>
            ))}
          </ol>
        </nav>
      </Container>
    </section>
    </>
  );
}

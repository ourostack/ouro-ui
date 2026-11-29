// What agents write with markdown: snippets whose cases are in markdown.cases.ts.
import { Markdown } from "@/registry/ouro/components/ouro/markdown/markdown";

export const markdown01 = <Markdown content="**Three** dinners">{""}</Markdown>;
export const markdown02 = <Markdown allowHtml>{"**Three** dinners"}</Markdown>;
export const markdownOk01 = <Markdown links={false} streaming headingLevel={2} className="mt-2">{"**Three** dinners"}</Markdown>;

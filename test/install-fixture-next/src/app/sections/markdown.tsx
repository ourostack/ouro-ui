import { Markdown } from "@/components/ouro/markdown/markdown";

// expect: data-ouro="markdown"
// expect: Rendered on the server
export default function MarkdownSection() {
  return <Markdown>{"**Rendered on the server**, with a [link](https://example.com)."}</Markdown>;
}

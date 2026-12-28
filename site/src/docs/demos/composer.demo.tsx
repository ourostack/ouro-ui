import { useRef, useState, type JSX, type SVGProps } from "react";
import { Autocomplete } from "@/registry/ouro/components/ouro/autocomplete/autocomplete";
import { Composer, type ComposerEditor, type ComposerQuote } from "@/registry/ouro/components/ouro/composer/composer";
import { Markdown } from "@/registry/ouro/components/ouro/markdown/markdown";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { Toolbar } from "@/registry/ouro/components/ouro/toolbar/toolbar";

// The live demo at the top of docs/composer/: the component as an app would use it, with its props, nothing else.

const question = { author: "Mia Torres", excerpt: "Could you send me the recipe for the rye loaf from Saturday?" };
const people = [{ value: "mia", label: "Mia Torres" }, { value: "jordan", label: "Jordan Lee" }];
const draft = "Hi @[Mia](mia), here's the **rye loaf**:\n\n1. Mix the dough.\n2. Let it rise overnight.";

function BoldIcon(props: SVGProps<SVGSVGElement>) {
  return <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" {...props}><path d="M6 4h5a3 3 0 0 1 0 6H6zM6 10h6a3 3 0 0 1 0 6H6z" /></svg>;
}

function ListIcon(props: SVGProps<SVGSVGElement>) {
  return <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" {...props}><path d="M8 6h8M8 10h8M8 14h8M4.5 6h.01M4.5 10h.01M4.5 14h.01" /></svg>;
}

export default function ComposerDemo(): JSX.Element {
  const editor = useRef<ComposerEditor>(null);
  const [quoted, setQuoted] = useState<Omit<ComposerQuote, "onRemove"> | undefined>(question);
  const [sent, setSent] = useState<{ text: string; quoted: typeof quoted }[]>([]);
  return (
    <div className="grid w-full max-w-lg gap-3">
      {sent.map((message, index) => (
        <Message key={index} variant="chat" role="user" name="You" quote={message.quoted}>
          <Markdown>{message.text}</Markdown>
        </Message>
      ))}
      <Autocomplete triggers={[{ char: "@", label: "People", items: people }]}>
        <Composer
          label="Message Mia"
          placeholder="Write a reply"
          description="Type @ to mention someone."
          format="rich"
          defaultValue={draft}
          defaultExpanded
          expandLabel="Long compose"
          resizable
          resizeLabel="Resize the reply"
          editorRef={editor}
          toolbar={<Toolbar label="Formatting" size="sm" keepFocus items={[
            { label: "Bold", icon: BoldIcon, hideLabel: true, onClick: () => editor.current?.format("bold") },
            { label: "Bulleted list", icon: ListIcon, hideLabel: true, onClick: () => editor.current?.format("bullets") },
          ]} />}
          quote={quoted && { ...quoted, onRemove: () => setQuoted(undefined) }}
          onSend={(text) => {
            setSent((messages) => [...messages, { text, quoted }]);
            setQuoted(undefined);
          }}
        />
      </Autocomplete>
    </div>
  );
}

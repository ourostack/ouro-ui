"use client";

import type { RefObject } from "react";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Popover } from "@/registry/ouro/components/ouro/popover/popover";
import { TextField } from "@/registry/ouro/components/ouro/text-field/text-field";

/** What {@link ComposerLinkForm} asks about and how it answers. */
interface ComposerLinkFormProps {
  ask: { label: string; address: string; original: string; existing: boolean };
  /** The typed address as a safe link, or `undefined` while it isn't one. */
  href: string | undefined;
  anchor: RefObject<HTMLElement | null>;
  onChange: (change: { label?: string; address?: string }) => void;
  /** Ends the asking: with the link to add or save, with none to leave the words as they were, or to unlink them. */
  onEnd: (href: string | undefined, label?: string, unlink?: boolean) => void;
}

/**
 * The rich Composer's link popover, loaded once its editor has mounted.
 *
 * Internal popover that a rich `Composer` opens on ⌘K.
 */
export default function ComposerLinkForm({ ask, href, anchor, onChange, onEnd }: ComposerLinkFormProps) {
  return (
    <Popover title={ask.existing ? "Edit link" : "Add a link"} open onOpenChange={(open) => open || onEnd(undefined)} anchor={anchor} side="top" align="start">
      <form
        data-slot="composer-link-form"
        data-ouro-composer-link=""
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (href) onEnd(href, ask.label !== ask.original ? ask.label.trim() || undefined : undefined);
        }}
      >
        <TextField label="Text" value={ask.label} onValueChange={(label: string) => onChange({ label })} className="min-w-0" />
        <TextField label="Link address" type="url" value={ask.address} onValueChange={(address: string) => onChange({ address })} autoFocus className="min-w-0" />
        <div data-slot="composer-link-actions" className="flex items-center justify-end gap-2">
          {ask.existing && (
            <Button type="button" variant="plain" onClick={() => onEnd(undefined, undefined, true)}>
              Unlink
            </Button>
          )}
          <Button type="submit" disabledReason={href ? undefined : "Type a web address first"}>
            {ask.existing ? "Save" : "Add link"}
          </Button>
        </div>
      </form>
    </Popover>
  );
}

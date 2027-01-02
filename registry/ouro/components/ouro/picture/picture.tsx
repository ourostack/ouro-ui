"use client";

import type { JSX } from "react";
import { PictureDrawing } from "@/registry/ouro/components/ouro/picture/picture-parts";
import { useAppPicture } from "@/registry/ouro/lib/ouro/app-files";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";

/** Props for {@link Picture}. */
export interface PictureProps {
  /** What the picture shows, for screen readers. */
  label: string;
  /**
   * The path of a PNG, JPEG or WebP in the app's files, at most 1024 pixels on a side.
   *
   * @claim "at most 1024 pixels on a side" registry/ouro/lib/ouro/picture-bytes.test.ts verify:testExists(registry/ouro/lib/ouro/picture-bytes.test.ts::checkPicture > takes a side of 1024 pixels and refuses one of 1025)
   */
  file: string;
  /** Drawn until the file holds a picture that can be shown. */
  emoji: string;
  /** A `#rrggbb` color behind the picture, the same in light and dark. The emoji is drawn without it. */
  paper?: string | undefined;
}

/**
 * A small picture from the app's own files, with an emoji in its place until the file is there.
 *
 * The app's files come from the `OuroScreen` around it. It looks when it's drawn and again when the file is
 * written, and keeps the first picture it can show until the file is deleted, so give a new picture a new path.
 *
 * Use `Avatar` instead for a person, and an `img` for a picture with an address on the web.
 *
 * @group Display
 * @example
 * <Picture label="A drawing from Sam" file="pictures/7f3a.png" emoji="👀" paper="#f4e6d0" />
 */
export function Picture({ label, file, emoji, paper }: PictureProps): JSX.Element {
  // Stryker disable next-line CallExpression,StringLiteral: this only checks the page's setup, and the name goes before this component's own messages, and it has none.
  useDevWarnings("Picture", undefined);
  const src = useAppPicture(file);
  return (
    <span
      data-ouro="picture"
      data-slot="picture"
      role="img"
      aria-label={label}
      className="inline-grid size-[1.625rem] max-h-full max-w-full shrink-0 place-items-center align-middle [container-type:size]"
    >
      {src
        ? <PictureDrawing src={src} paper={paper} className="size-[100cqmin]" />
        : <span data-slot="picture-emoji" aria-hidden="true" className="text-[80cqmin] leading-none whitespace-nowrap">{emoji}</span>}
    </span>
  );
}

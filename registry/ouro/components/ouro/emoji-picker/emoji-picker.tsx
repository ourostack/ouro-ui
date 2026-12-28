"use client";

import { cloneElement, useEffect, useLayoutEffect, useRef, useState, type JSX, type KeyboardEvent, type MouseEvent, type ReactElement, type Ref, type RefObject } from "react";
import { announce } from "@/registry/ouro/lib/ouro/announce";
import { checkOpenMode } from "@/registry/ouro/lib/ouro/open-mode";
import { useMergedRef } from "@/registry/ouro/lib/ouro/refs";
import { serverElement } from "@/registry/ouro/lib/ouro/server-element";
import { useSheetPresentation } from "@/registry/ouro/lib/ouro/use-sheet-presentation";
import type { PopoverPresentation } from "@/registry/ouro/components/ouro/popover/popover";
import { useLatchedSheet } from "@/registry/ouro/components/ouro/sheet/sheet-loader";
import { useLoadedEmojiPicker } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker-loader";
import type { EmojiPickerProps } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker-lazy";

export type {
  EmojiPickerBaseProps,
  EmojiPickerCatalogueControlledProps,
  EmojiPickerCatalogueProps,
  EmojiPickerCatalogueSelection,
  EmojiPickerCatalogueWithTriggerProps,
  EmojiPickerCategory,
  EmojiPickerControlledProps,
  EmojiPickerControlledOpening,
  EmojiPickerEmoji,
  EmojiPickerProps,
  EmojiPickerSelection,
  EmojiPickerTriggerOpening,
  EmojiPickerUnicodeProps,
  EmojiPickerWithTriggerProps,
  EmojiRender,
} from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker-lazy";
export type { EmojiSkinTone } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker-styles";

type RuntimeProps = {
  label: string;
  trigger?: ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  anchor?: RefObject<HTMLElement | null>;
  presentation?: PopoverPresentation;
} & Record<string, unknown>;

type TriggerProps = {
  ref?: Ref<HTMLElement> | undefined;
  onClick?: ((event: MouseEvent<HTMLElement>) => void) | undefined;
  onKeyDown?: ((event: KeyboardEvent<HTMLElement>) => void) | undefined;
  "aria-busy"?: boolean | "true" | "false" | undefined;
};

const loadFailure = "EmojiPicker couldn't load. Try opening it again.";

/**
 * An emoji picker for reactions and for putting emoji into text. Its trigger is drawn immediately; the picker panel
 * loads the first time it opens.
 *
 * Use `ReactionBar` instead to show a message's reactions and its few quick ones, with an EmojiPicker beside it for the
 * rest. Use `Command` instead for a searchable list of actions.
 *
 * @claim "Its trigger is drawn immediately" registry/ouro/components/ouro/emoji-picker/emoji-picker.tsx verify:fileLine(registry/ouro/components/ouro/emoji-picker/emoji-picker.tsx, /triggerNode/)
 * @claim "the picker panel loads the first time it opens" registry/ouro/components/ouro/emoji-picker/emoji-picker.tsx verify:fileLine(registry/ouro/components/ouro/emoji-picker/emoji-picker.tsx, /useLoadedEmojiPicker\(isOpenNow\)/)
 * @group Chat
 * @see https://ui.ouroboros.bot/docs/emoji-picker
 *
 * @example
 * <EmojiPicker
 *   label="Add a reaction"
 *   trigger={<Button aria-label="Add a reaction"><SmileIcon /></Button>}
 *   categories={categories}
 *   onSelect={(selection) => react(message.id, selection.emoji)}
 * />
 */
export function EmojiPicker(props: EmojiPickerProps): JSX.Element {
  const {
    trigger,
    open,
    onOpenChange,
    anchor,
    presentation = "auto",
    ...contentProps
  } = props as unknown as RuntimeProps;
  checkOpenMode("EmojiPicker", "emoji picker", trigger !== undefined, open, onOpenChange);
  const controlled = open !== undefined;
  const [ownOpen, setOwnOpen] = useState(false);
  const isOpenNow = controlled ? open : ownOpen;
  const setOpen = controlled ? onOpenChange! : setOwnOpen;
  const { module, failed } = useLoadedEmojiPicker(isOpenNow);
  const { pending: sheetPending } = useLatchedSheet(useSheetPresentation(presentation), isOpenNow);

  const focusOwner = useRef<Element | null>(null);
  const wasOpen = useRef(false);
  const failureHandled = useRef(false);

  const isPending = isOpenNow && ((!module && !failed) || sheetPending);
  useLayoutEffect(() => {
    if (!isOpenNow) {
      wasOpen.current = false;
      focusOwner.current = null;
      return;
    }
    if (!wasOpen.current) {
      wasOpen.current = true;
      focusOwner.current = document.activeElement;
    }
    if (!isPending) return;
    const handleFocus = (event: FocusEvent) => {
      const owner = focusOwner.current;
      const target = event.target;
      if (owner && target instanceof Node && (owner === target || owner.contains(target))) return;
      setOpen(false);
    };
    document.addEventListener("focusin", handleFocus);
    return () => document.removeEventListener("focusin", handleFocus);
  }, [isOpenNow, isPending, setOpen]);

  useEffect(() => {
    if (!isOpenNow) {
      failureHandled.current = false;
      return;
    }
    if (isOpenNow && failed && !failureHandled.current) {
      failureHandled.current = true;
      setOpen(false);
      announce(loadFailure);
    }
  }, [failed, isOpenNow, setOpen]);

  const triggerRef = useRef<HTMLElement>(null);
  const triggerElement = serverElement(trigger);
  const triggerProps = (triggerElement?.props ?? {}) as TriggerProps;
  const mergedTriggerRef = useMergedRef(triggerProps.ref, triggerRef);
  const triggerNode =
    triggerElement !== undefined &&
    cloneElement(triggerElement as ReactElement<TriggerProps & { "aria-haspopup"?: string; "aria-expanded"?: boolean }>, {
      ref: mergedTriggerRef,
      onClick: (event: MouseEvent<HTMLElement>) => {
        triggerProps.onClick?.(event);
        if (!event.defaultPrevented) setOpen(!isOpenNow);
      },
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        triggerProps.onKeyDown?.(event);
        if (!event.defaultPrevented && event.key === "Escape" && isPending) {
          event.preventDefault();
          setOpen(false);
        }
      },
      "aria-haspopup": "dialog",
      "aria-expanded": isOpenNow,
      "aria-busy": isPending ? true : triggerProps["aria-busy"],
    });

  const Picker = module?.EmojiPickerLoaded;
  const pickerProps = {
    ...contentProps,
    open: isOpenNow,
    onOpenChange: setOpen,
    anchor: controlled ? anchor! : triggerRef,
    presentation,
  } as EmojiPickerProps;

  return (
    <>
      {triggerNode}
      {Picker && <Picker {...pickerProps} />}
    </>
  );
}

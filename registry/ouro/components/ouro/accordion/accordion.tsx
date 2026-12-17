"use client";

import { Accordion as BaseAccordion } from "@base-ui/react/accordion";
import { useId, useRef, type JSX, type ReactNode, type Ref } from "react";
import { Tooltip } from "@/registry/ouro/components/ouro/tooltip/tooltip";
import { useDisabledReason } from "@/registry/ouro/lib/ouro/disabled-reason";
import { CssPanel } from "@/registry/ouro/lib/ouro/css-panel";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { devThrow } from "@/registry/ouro/lib/ouro/dev";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";
import {
  headerClass,
  headingLevels,
  iconClass,
  itemClass,
  ownLook,
  panelContentClass,
  rootClass,
  triggerClass,
  type AccordionHeadingLevel,
} from "@/registry/ouro/components/ouro/accordion/accordion-styles";

export type { AccordionHeadingLevel } from "@/registry/ouro/components/ouro/accordion/accordion-styles";

/** One item: a title that opens and closes its content. */
export interface AccordionItem {
  /**
   * Identifies the item: `value`, `defaultValue` and `onValueChange` use it. Unique within the
   * accordion. @default the item's index, as a string ("0", "1", …)
   */
  value?: string | undefined;
  /**
   * The title, always visible. It is the button that opens the item, inside a heading.
   *
   * @claim "The title, always visible" registry/ouro/components/ouro/accordion/accordion.test.tsx verify:testExists(registry/ouro/components/ouro/accordion/accordion.test.tsx::Accordion > renders each title as a button inside an h3, all closed)
   */
  title: ReactNode;
  /** What shows while the item is open. */
  content: ReactNode;
  /** Shows the item but keeps it from opening or closing. */
  disabled?: boolean | undefined;
  /**
   * Why the item can't be opened or closed now. Passing a reason turns the item off as `disabled`
   * does, but its title stays in the Tab order, pressing it does nothing, and the reason shows as
   * its tooltip on hover and focus and is read as its description. It wins over `disabled`.
   * `undefined` leaves the item on and keeps its place.
   * @example
   * { title: "Billing", content: <Billing />, disabledReason: isOwner ? undefined : "Only the owner can change billing" }
   */
  disabledReason?: string | undefined;
}

/**
 * Props every Accordion takes.
 *
 * @claim "Props every Accordion takes" registry/ouro/components/ouro/accordion/accordion.tsx verify:fileLine(registry/ouro/components/ouro/accordion/accordion.tsx, /export function Accordion\(props: AccordionProps\)/)
 */
export interface AccordionBaseProps {
  /** The items, in order. */
  items: readonly AccordionItem[];
  /**
   * The outline level of each title, so the items sit in the page's heading structure:
   * `headingLevel={2}` renders `<h2>`. @default 3
   * @claim "The outline level of each title" registry/ouro/components/ouro/accordion/accordion.test.tsx verify:testExists(registry/ouro/components/ouro/accordion/accordion.test.tsx::Accordion > sets the heading level with headingLevel)
   * @claim "The outline level of each title" registry/ouro/components/ouro/accordion/accordion.test.tsx verify:testExists(registry/ouro/components/ouro/accordion/accordion.test.tsx::Accordion > renders each title as a button inside an h3, all closed)
   */
  headingLevel?: AccordionHeadingLevel | (number & { 'Use 2, 3, 4, 5 or 6': never }) | undefined;
  /**
   * Keeps every item from opening or closing.
   *
   * @claim "Keeps every item from opening or" registry/ouro/components/ouro/accordion/accordion.test.tsx verify:testExists(registry/ouro/components/ouro/accordion/accordion.test.tsx::Accordion > keeps every item from opening or closing when disabled)
   * @claim "Keeps every item from opening or" https://base-ui.com/react/components/accordion verify:urlOk(https://base-ui.com/react/components/accordion)
   */
  disabled?: boolean | undefined;
  /** Layout only: margins, width, grid placement (`mt-6`). Appearance classes warn in development. */
  className?: string | undefined;
  ref?: Ref<HTMLDivElement> | undefined;

  /** Not a prop. One item opens at a time by default; for several, pass `multiple`: `<Accordion multiple>`. */
  type?: { 'Use <Accordion multiple> for several open items; one at a time is the default': never };
  /**
   * Not a prop. An open item always closes when its title is pressed again.
   *
   * @claim "An open item always closes when" registry/ouro/components/ouro/accordion/accordion.test.tsx verify:testExists(registry/ouro/components/ouro/accordion/accordion.test.tsx::Accordion > opens one item at a time by default, and closes the open one when pressed again)
   */
  collapsible?: { 'Remove it: an open item always closes when pressed': never };
  /** Not a prop. Ouro UI uses `onValueChange`: `<Accordion onValueChange={(value) => …}>`. */
  onChange?: { 'Use <Accordion onValueChange={(value) => ...}>': never };
}

/**
 * One item open at a time (the default). The value is the open item's, or `null` when all are closed.
 *
 * @claim "The value is the open item's" registry/ouro/components/ouro/accordion/accordion.test.tsx verify:testExists(registry/ouro/components/ouro/accordion/accordion.test.tsx::Accordion > closes every item with a controlled null)
 */
export type AccordionSingleProps = AccordionBaseProps & {
  /** Lets several items be open at once, and makes the value a list. */
  multiple?: false | undefined;
  /**
   * The open item's value, or `null` for none, when you control it. Pair it with `onValueChange`.
   *
   * @claim "The open item's value, or `null`" registry/ouro/components/ouro/accordion/accordion.test.tsx verify:testExists(registry/ouro/components/ouro/accordion/accordion.test.tsx::Accordion > follows a controlled value)
   */
  value?: string | null | undefined;
  /** The item open first, when the component keeps its own state. @default none */
  defaultValue?: string | null | undefined;
  /** Called with the open item's value, or `null` when the person closes it. */
  onValueChange?: ((value: string | null) => void) | undefined;
};

/** Several items open at once. The value is the list of open items. */
export type AccordionMultipleProps = AccordionBaseProps & {
  /** Lets several items be open at once, and makes the value a list. */
  multiple: true;
  /** The open items' values, when you control them. Pair it with `onValueChange`. */
  value?: readonly string[] | undefined;
  /** The items open first, when the component keeps its own state. @default [] */
  defaultValue?: readonly string[] | undefined;
  /** Called with the open items' values whenever one opens or closes. */
  onValueChange?: ((value: string[]) => void) | undefined;
};

/** Props for {@link Accordion}. `multiple` switches the value from one string to a list. */
export type AccordionProps = AccordionSingleProps | AccordionMultipleProps;

/** A value in either mode, as Base UI's list. */
function toList(value: string | null | readonly string[] | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  if (value === null) return [];
  return typeof value === "string" ? [value] : [...value];
}

/** One item's title and panel. The panel is Ouro's own CSS panel. */
function Row({ item, Heading, open }: { item: AccordionItem; Heading: `h${AccordionHeadingLevel}`; open: boolean }): JSX.Element {
  const triggerId = useId();
  const panelId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const reason = useDisabledReason(item, undefined);
  const headerFor = (shown: boolean) => {
    const trigger = (
      <BaseAccordion.Trigger
      data-slot="accordion-trigger"
      ref={triggerRef}
      id={triggerId}
      aria-controls={shown ? panelId : undefined}
      aria-describedby={reason.describedBy}
      {...(reason.off ? { "aria-disabled": true, "data-disabled": "" } : {})}
      data-ouro-control="accordion"
      data-ouro-part="trigger"
      className={triggerClass}
    >
      {item.title}
      <Chevron />
      {reason.note}
    </BaseAccordion.Trigger>
    );
    return (
      <BaseAccordion.Header key={2} data-slot="accordion-header" render={<Heading data-slot="accordion-header" />} className={headerClass}>
        {reason.wrapped ? <Tooltip content={reason.reason}>{trigger}</Tooltip> : trigger}
      </BaseAccordion.Header>
    );
  };
  return (
    <>
      <CssPanel
        before={headerFor}
        id={panelId}
        role="region"
        aria-labelledby={triggerId}
        open={open}
        // Stryker disable next-line OptionalChaining: the trigger is mounted whenever its panel can be found.
        onFound={() => triggerRef.current?.click()}
        contentClassName={panelContentClass}
      >
        {item.content}
      </CssPanel>
    </>
  );
}

function Chevron(): JSX.Element {
  return (
    <svg
      aria-hidden="true"
      data-slot="accordion-icon"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={iconClass}
    >
      <path d="m4 6 4 4 4-4" />
    </svg>
  );
}

/**
 * A stack of titles that each open their own content, for FAQs and long settings pages. One
 * item opens at a time unless you pass `multiple`. Panels grow to their content height with
 * CSS, titles sit inside headings, closed content is in the server HTML and found by the
 * page search of browsers that support `hidden="until-found"`, and rows are 44px tall on touch screens.
 *
 * Use `Collapsible` instead for a single section that opens and closes. Use `Tabs` instead
 * when exactly one section always shows and the titles fit in a row.
 *
 * @group Lists
 * @see https://ui.ouroboros.bot/docs/accordion
 *
 * @example
 * <Accordion
 *   items={[
 *     { value: "storage", title: "How long does it keep?", content: "Three days in the fridge." },
 *     { value: "freeze", title: "Can I freeze it?", content: "Yes, for up to a month." },
 *   ]}
 * />
 * <Accordion multiple defaultValue={["storage"]} items={items} />
 * @claim "Panels grow to their content height" registry/ouro/components/ouro/accordion/accordion.test.tsx verify:testExists(registry/ouro/components/ouro/accordion/accordion.test.tsx::Accordion > lets the browser's page search find and open a closed item, and hides it plainly where until-found is unsupported)
 * @claim "Panels grow to their content height" registry/ouro/components/ouro/accordion/accordion.test.tsx verify:testExists(registry/ouro/components/ouro/accordion/accordion.test.tsx::Accordion > animates the panel to its measured height)
 * @claim "Panels grow to their content height" registry/ouro/components/ouro/accordion/accordion.test.tsx verify:testExists(registry/ouro/components/ouro/accordion/accordion.test.tsx::Accordion > gives every trigger at least a 44px row on a coarse pointer, or 40px otherwise)
 * @claim "Panels grow to their content height" registry/ouro/components/ouro/accordion/accordion.test.tsx verify:testExists(registry/ouro/components/ouro/accordion/accordion.test.tsx::Accordion > links each trigger and panel in server HTML and hydrates without a mismatch)
 * @claim "A stack of titles that each" registry/ouro/components/ouro/accordion/accordion.test.tsx verify:testExists(registry/ouro/components/ouro/accordion/accordion.test.tsx::Accordion > opens one item at a time by default, and closes the open one when pressed again)
 * @claim "A stack of titles that each" registry/ouro/components/ouro/accordion/accordion.test.tsx verify:testExists(registry/ouro/components/ouro/accordion/accordion.test.tsx::Accordion > keeps several items open with multiple)
 */
export function Accordion(props: AccordionProps): JSX.Element {
  const {
    items,
    multiple,
    value,
    defaultValue,
    onValueChange,
    headingLevel: levelProp = 3,
    disabled,
    className,
    ref,
    // Guard props (hint types), dropped here so they never reach the DOM.
    type,
    collapsible,
    onChange,
  } = props;
  // A level that is not one of Ouro UI's (a type error) warns and renders h3.
  const level = headingLevels.includes(levelProp as AccordionHeadingLevel) ? (levelProp as AccordionHeadingLevel) : 3;
  const values = items.map((item, index) => item.value ?? String(index));
  const duplicate = values.find((candidate, index) => values.indexOf(candidate) !== index);
  if (duplicate !== undefined) {
    // Two items with one value would open and close together.
    devThrow(
      "Accordion",
      `two items have the value "${duplicate}"`,
      process.env.NODE_ENV !== "production" ? "give each item its own value" : /* istanbul ignore next @preserve -- production only */ "",
    );
  }
  useAppearanceClassNameCheck(
    "Accordion",
    className,
    process.env.NODE_ENV !== "production" ? ownLook("Accordion") : /* istanbul ignore next @preserve -- production only */ "",
  );
  useDevWarnings(
    "Accordion",
    process.env.NODE_ENV !== "production"
      ? () => {
          const typeValue = type as unknown;
          return [
            typeValue !== undefined && [
              `type="${String(typeValue)}" is not a prop`,
              typeValue === "multiple" ? "<Accordion multiple>" : "<Accordion> (one item opens at a time by default)",
            ],
            collapsible !== undefined && ["collapsible is not a prop; an open item always closes when pressed", "<Accordion>"],
            onChange !== undefined && ["onChange is not a prop", "<Accordion onValueChange={(value) => …}>"],
            level !== levelProp && [
              `headingLevel={${String(levelProp)}} is not a heading level; use ${headingLevels.join(", ")}`,
              "<Accordion headingLevel={3}>",
            ],
            multiple === true &&
              typeof defaultValue === "string" && [
                "with multiple, defaultValue is a list",
                `<Accordion multiple defaultValue={["${defaultValue}"]}>`,
              ],
            multiple !== true &&
              Array.isArray(value) && ["value is a list, which needs multiple", `<Accordion multiple value={${JSON.stringify(value)}}>`],
          ];
        }
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );
  const Heading = `h${level}` as const;
  return (
    <BaseAccordion.Root
      data-slot="accordion"
      ref={ref}
      multiple={multiple === true}
      value={toList(value)}
      defaultValue={toList(defaultValue)}
      onValueChange={
        onValueChange
          ? (next: string[]) => {
              if (multiple === true) (onValueChange as (value: string[]) => void)(next);
              else (onValueChange as (value: string | null) => void)(next[0] ?? null);
            }
          : undefined
      }
      disabled={disabled}
      data-ouro="accordion"
      className={cn(rootClass, className)}
    >
      {items.map((item, index) => (
        <BaseAccordion.Item
          key={values[index]}
          data-slot="accordion-item"
          value={values[index]}
          // Stryker disable next-line BooleanLiteral: a Base UI item that is disabled still opens nothing and the reason's trigger sets its own aria-disabled, so the two read the same.
          disabled={item.disabledReason ? false : item.disabled === true}
          onOpenChange={item.disabledReason ? (_open, details) => details.cancel() : undefined}
          className={itemClass}
          render={(props, state) => (
            <div {...props}>
              <Row item={item} Heading={Heading} open={state.open} />
            </div>
          )}
        />
      ))}
    </BaseAccordion.Root>
  );
}

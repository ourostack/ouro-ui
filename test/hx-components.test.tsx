import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Sidebar, type SidebarSection } from "@/registry/ouro/components/ouro/sidebar/sidebar";
import { Checkbox } from "@/registry/ouro/components/ouro/checkbox/checkbox";
import { Switch } from "@/registry/ouro/components/ouro/switch/switch";
import { TextField } from "@/registry/ouro/components/ouro/text-field/text-field";
import { Tabs } from "@/registry/ouro/components/ouro/tabs/tabs";
import { Avatar } from "@/registry/ouro/components/ouro/avatar/avatar";
import { Badge } from "@/registry/ouro/components/ouro/badge/badge";
import { Card } from "@/registry/ouro/components/ouro/card/card";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { DescriptionList } from "@/registry/ouro/components/ouro/description-list/description-list";
import { Field } from "@/registry/ouro/components/ouro/field/field";
import { FieldControl } from "@/registry/ouro/components/ouro/field/field-parts";
import { Item } from "@/registry/ouro/components/ouro/item/item";
import { ItemGroup } from "@/registry/ouro/components/ouro/item/item-group";
import { OuroScreen, type OuroScreenPartProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { ScreenTab } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen-parts";
import { PageHeader } from "@/registry/ouro/components/ouro/page-header/page-header";
import { Progress } from "@/registry/ouro/components/ouro/progress/progress";
import { ReactionBar } from "@/registry/ouro/components/ouro/reaction-bar/reaction-bar";
import { Reaction } from "@/registry/ouro/components/ouro/reaction-ring/reaction";
import { ReactionRing } from "@/registry/ouro/components/ouro/reaction-ring/reaction-ring";
import { SegmentedControl } from "@/registry/ouro/components/ouro/segmented-control/segmented-control";
import { Select } from "@/registry/ouro/components/ouro/select/select";
import { Separator } from "@/registry/ouro/components/ouro/separator/separator";
import { Skeleton } from "@/registry/ouro/components/ouro/skeleton/skeleton";
import { Spinner } from "@/registry/ouro/components/ouro/spinner/spinner";
import { SyncStatus } from "@/registry/ouro/components/ouro/sync-status/sync-status";
import { TabBar } from "@/registry/ouro/components/ouro/tab-bar/tab-bar";
import { ConversationList } from "@/registry/ouro/components/ouro/conversation-list/conversation-list";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { Reorderable } from "@/registry/ouro/components/ouro/reorderable/reorderable";
import { SwipeActions } from "@/registry/ouro/components/ouro/swipe-actions/swipe-actions";
import { Table } from "@/registry/ouro/components/ouro/table/table";
import { UpdateSurface } from "@/registry/ouro/components/ouro/update-surface/update-surface";
import { screenCatalog, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";
import avatarSpec from "./fixtures/hx-components/avatar.spec.json";
import badgeSpec from "./fixtures/hx-components/badge.spec.json";
import centeredSpec from "./fixtures/a2ui/screen/centered.spec.json";
import cardSpec from "./fixtures/hx-components/card.spec.json";
import composerSpec from "./fixtures/hx-components/composer.spec.json";
import descriptionListSpec from "./fixtures/hx-components/description-list.spec.json";
import fieldSpec from "./fixtures/hx-components/field.spec.json";
import itemSpec from "./fixtures/hx-components/item.spec.json";
import itemGroupSpec from "./fixtures/hx-components/item-group.spec.json";
import pageSpec from "./fixtures/hx-components/page.spec.json";
import pageHeaderSpec from "./fixtures/hx-components/page-header.spec.json";
import progressSpec from "./fixtures/hx-components/progress.spec.json";
import reactionBarSpec from "./fixtures/hx-components/reaction-bar.spec.json";
import reactionSpec from "./fixtures/hx-components/reaction.spec.json";
import reactionRingSpec from "./fixtures/hx-components/reaction-ring.spec.json";
import segmentedControlSpec from "./fixtures/hx-components/segmented-control.spec.json";
import selectSpec from "./fixtures/hx-components/select.spec.json";
import separatorSpec from "./fixtures/hx-components/separator.spec.json";
import skeletonSpec from "./fixtures/hx-components/skeleton.spec.json";
import spinnerSpec from "./fixtures/hx-components/spinner.spec.json";
import syncStatusSpec from "./fixtures/hx-components/sync-status.spec.json";
import tabBarSpec from "./fixtures/hx-components/tab-bar.spec.json";
import tabViewSpec from "./fixtures/hx-components/tab-view.spec.json";
import tabSpec from "./fixtures/hx-components/tab.spec.json";
import messageSpec from "./fixtures/hx-components/message.spec.json";
import messageListSpec from "./fixtures/hx-components/message-list.spec.json";
import conversationListSpec from "./fixtures/hx-components/conversation-list.spec.json";
import reorderableSpec from "./fixtures/hx-components/reorderable.spec.json";
import swipeActionsSpec from "./fixtures/hx-components/swipe-actions.spec.json";
import updateSurfaceSpec from "./fixtures/hx-components/update-surface.spec.json";
import tableSpec from "./fixtures/hx-components/table.spec.json";
import buttonSpec from "./fixtures/hx-components/button.spec.json";
import checkboxSpec from "./fixtures/hx-components/checkbox.spec.json";
import sidebarSpec from "./fixtures/hx-components/sidebar.spec.json";
import switchSpec from "./fixtures/hx-components/switch.spec.json";
import tabsSpec from "./fixtures/hx-components/tabs.spec.json";
import textFieldSpec from "./fixtures/hx-components/text-field.spec.json";

interface Stop {
  role?: string;
  name?: string;
  slot?: string;
}
interface Case {
  id: string;
  props: Record<string, unknown>;
  slots?: Record<string, string>;
  agent: { role?: string; name?: string; children?: { role: string; name: string }[] };
  focusOrder?: Stop[];
}
interface Spec {
  name: string;
  cases: Case[];
  /** `focusOrder` holds, by case id, web's own stops where they differ from the case's (the spec's deviations say why). */
  platforms?: { web?: { focusOrder?: Record<string, Stop[]> } };
}

const split = (text: string) => text.split(";").map((part) => part.trim());

const wordsCatalog = screenCatalog({ "App.Words": { description: "What the page holds.", props: { text: { description: "Its words.", required: true, type: { kind: "string" } } } } });
const wordsParts = { "App.Words": ({ node }: OuroScreenPartProps) => <button type="button" data-slot="content">{String(node.props.text)}</button> };

/** What draws each role a centred group's case holds; the kit has no Screen.Picture yet, so an image is the app's own part. */
const centeredParts: Record<string, string> = { image: "App.Picture", heading: "Heading", text: "Text", button: "Screen.Button" };
const pictureCatalog = screenCatalog({ "App.Picture": { description: "A picture.", namedBy: "label", props: { label: { description: "What it shows.", required: true, type: { kind: "string" } } } } });
const pictureParts = { "App.Picture": ({ node }: OuroScreenPartProps) => <span role="img" aria-label={String(node.props.label)} /> };

const renderers: Record<string, (c: Case) => ReactNode> = {
  "tab-view": (c) => {
    const children: ComposedNode[] = c.slots!.tabs!.split(";").map((name) => {
      const label = name.trim();
      const id = label.toLowerCase();
      return { id, component: "Screen.Tab", props: { label, icon: id === "feed" ? "chat" : id === "me" ? "person" : "target" }, children: id === c.props.current ? [{ id: "page", component: "Screen.Page", props: { title: "The Toilet" }, children: [{ id: "share", component: "Screen.Button", props: { label: "Share" }, children: [] }] }] : [] };
    });
    const tree: ComposedNode = { id: "main", component: "Screen.TabView", props: c.props as ComposedNode["props"], children };
    return <OuroScreen catalog={screenCatalog()} tree={tree} onEvent={() => tree} onProblems={(problems) => { throw new Error(JSON.stringify(problems)); }} />;
  },
  tab: (c) => <ScreenTab node={{ id: "tab", component: "Screen.Tab", props: c.props as ComposedNode["props"], children: [] }} current={c.id === "current"} onSelect={() => {}} />,
  centered: (c) => {
    const held = c.agent.children!.map(({ role, name }): ComposedNode => ({ id: role, component: centeredParts[role]!, props: role === "image" || role === "button" ? { label: name } : { text: name }, children: [] }));
    const tree: ComposedNode = { id: "group", component: "Screen.Centered", props: c.props as ComposedNode["props"], children: held };
    return <OuroScreen catalog={pictureCatalog} tree={tree} components={pictureParts} onEvent={() => tree} onProblems={(problems) => { throw new Error(JSON.stringify(problems)); }} />;
  },
  page: (c) => {
    const tree: ComposedNode = { id: "page", component: "Screen.Page", props: c.props as ComposedNode["props"], children: [{ id: "content", component: "App.Words", props: { text: c.slots!.content! }, children: [] }] };
    return <OuroScreen catalog={wordsCatalog} tree={tree} components={wordsParts} onEvent={() => tree} onProblems={(problems) => { throw new Error(JSON.stringify(problems)); }} />;
  },
  button: (c) => (
    <Button tone={c.props.tone as "primary"} variant={c.props.variant as "soft"} onClick={() => {}}>
      {String(c.props.label ?? c.agent.name)}
    </Button>
  ),
  tabs: (c) => {
    const items = split(c.slots!.items!).map((entry) => {
      const label = entry.replace(/\s*\(disabled\)$/, "");
      return {
        value: label === "Ingredients" ? "ingredients" : label.toLowerCase(),
        label,
        disabled: entry.endsWith("(disabled)") || undefined,
        content: c.slots!.panel ? <span data-slot="panel">{c.slots!.panel}</span> : undefined,
      };
    });
    return <Tabs label={String(c.props.label)} value={String(c.props.value)} orientation={c.props.orientation as "vertical"} items={items} />;
  },
  checkbox: (c) => (
    <Checkbox label={String(c.props.label)} required={c.props.required === true} indeterminate={c.props.indeterminate === true} checked={false} onCheckedChange={() => {}} />
  ),
  switch: (c) => (
    <Switch
      label={String(c.props.label)}
      description={c.props.description as string | undefined}
      required={c.props.required === true}
      defaultChecked={c.props.checked === true}
    />
  ),
  "text-field": (c) => (
    <TextField
      label={String(c.props.label)}
      type={c.props.type as "email" | undefined}
      required={c.props.required === true}
      description={c.props.description as string | undefined}
      error={c.props.error as string | undefined}
      defaultValue={c.props.value as string | undefined}
    />
  ),
  avatar: (c) => (
    <Avatar name={String(c.props.name)} presence={c.props.presence as "busy"} presenceLabel={c.props.presenceLabel as string} size={c.props.size as "lg"} />
  ),
  badge: (c) => (
    <Badge tone={c.props.tone as "success"} variant={c.props.variant as "soft"} count={/^\d+$/.test(String(c.props.text)) || undefined}>
      {String(c.props.text)}
    </Badge>
  ),
  card: (c) => (
    <Card
      title={String(c.props.title)}
      description={c.props.description as string | undefined}
      variant={c.props.variant as "outline" | "plain" | undefined}
      size={c.props.size as "md" | "sm" | undefined}
      action={c.slots!.action && <Button variant="soft">{c.slots!.action}</Button>}
    >
      <a href="#content" data-slot="content">{c.slots!.content}</a>
    </Card>
  ),
  "update-surface": (c) => {
    // Every action the case has gets a handler, so one web shows in the wrong state is an extra stop.
    const handler = (name: string) => (c.props[name] ? () => {} : undefined);
    return (
      <UpdateSurface
        state={c.props.state as "current"}
        appName={String(c.props.appName)}
        presentation={c.props.presentation as "prominent" | undefined}
        current={c.props.current as string | undefined}
        version={c.props.version as string | undefined}
        channel={c.props.channel as string | undefined}
        progress={c.props.progress as number | undefined}
        message={c.props.message as string | undefined}
        checkedAt={c.props.checkedAt as string | undefined}
        whatsNew={c.props.whatsNew ? { version: c.props.whatsNewVersion as string | undefined, text: String(c.props.whatsNew) } : undefined}
        back={c.props.backVersion ? { version: String(c.props.backVersion) } : undefined}
        onCheck={handler("onCheck")}
        onDownload={handler("onDownload")}
        onRelaunch={handler("onRelaunch")}
        onGoBack={handler("onGoBack")}
        onOpenRelease={handler("onOpenRelease")}
      />
    );
  },
  composer: (c) => (
    <Composer
      label={String(c.props.label)}
      placeholder={c.props.placeholder as string | undefined}
      sending={c.props.sending === true}
      sendDisabledReason={c.props.sendDisabledReason as string | undefined}
      onSend={() => {}}
    />
  ),
  "description-list": (c) => (
    <DescriptionList
      items={split(c.slots!.items!).map((entry) => {
        const [term, details] = entry.split(": ");
        return { term: term!, details: details! };
      })}
    />
  ),
  field: (c) => (
    <Field label={String(c.props.label)} required={c.props.required === true} description={c.props.description as string | undefined} error={c.props.error as string | undefined}>
      <FieldControl />
    </Field>
  ),
  item: (c) => {
    // A slot core's focus order names holds a control; any other holds words.
    const part = (slot: "content" | "actions") => {
      const words = c.slots?.[slot];
      return words && (c.focusOrder!.some((stop) => stop.slot === slot) ? <button type="button" data-slot={slot}>{words}</button> : <Badge>{words}</Badge>);
    };
    return (
      <Item
        title={String(c.props.title)}
        description={String(c.props.description)}
        mediaSize={c.props.mediaSize as "icon"}
        content={part("content")}
        actions={part("actions")}
        {...(c.agent.role === "button" ? { onSelect: () => {} } : {})}
      />
    );
  },
  "item-group": (c) => (
    <ItemGroup label={String(c.props.label)} empty={c.props.empty as string | undefined}>
      {c.slots?.items ? c.slots.items.split(", ").map((title) => <Item key={title} title={title} />) : undefined}
    </ItemGroup>
  ),
  "page-header": (c) => (
    <PageHeader title={String(c.props.title)} eyebrow={String(c.props.eyebrow)} description={String(c.props.description)} actions={<Button>{c.slots!.actions}</Button>} />
  ),
  progress: (c) => (
    <Progress
      label={String(c.props.label)}
      value={typeof c.props.value === "number" ? c.props.value : null}
      max={c.props.max as number | undefined}
      showValue={c.props.showValue === true}
    />
  ),
  reaction: (c) => (
    <Reaction
      label={String(c.props.label)}
      emoji={String(c.props.emoji)}
      mine={c.props.mine === true}
      disabled={c.props.disabled === true}
      onPress={() => {}}
    />
  ),
  "reaction-ring": (c) => (
    <ReactionRing
      label={String(c.props.label)}
      closeLabel={c.props.closeLabel as string | undefined}
      open={c.props.open === true}
      disabled={c.props.disabled === true}
      centre={c.slots?.centre}
      reactions={c.slots!.content!.split(", ").map((label) => ({
        id: label,
        label,
        emoji: label === "Raised hands" ? "🙌" : "🔥",
      }))}
      onPress={() => {}}
    />
  ),
  "reaction-bar": (c) => (
    <ReactionBar
      label={String(c.props.label)}
      disabled={c.props.disabled === true}
      onMore={c.props.showMore === true ? () => {} : undefined}
      onReact={() => {}}
      reactions={split(c.slots!.reactions!).map((entry) => {
        const [key, rest] = entry.split(": ");
        const [emoji, label, count, mine] = rest!.split(" | ");
        return { key: key!, emoji: emoji!, label: label!, count: Number(count), mine: mine === "mine" || undefined };
      })}
    />
  ),
  "segmented-control": (c) => (
    <SegmentedControl
      label={String(c.props.label)}
      hideLabel={c.props.hideLabel === true}
      value={String(c.props.value)}
      onValueChange={() => {}}
      items={split(c.slots!.items!).map((label) => ({ value: label.toLowerCase(), label }))}
    />
  ),
  select: (c) => (
    <Select
      label={String(c.props.label)}
      placeholder={c.props.placeholder as string | undefined}
      required={c.props.required === true}
      error={c.props.error as string | undefined}
      defaultValue={c.props.value as string | undefined}
      options={c.slots!.options!.split(", ").map((label) => ({ value: label.toLowerCase(), label }))}
    />
  ),
  separator: (c) => <Separator label={String(c.props.label)} />,
  skeleton: (c) => <Skeleton shape={c.props.shape as "text"} lines={c.props.lines as number} />,
  spinner: (c) => <Spinner label={String(c.props.label)} size={c.props.size as "sm"} />,
  "sync-status": (c) => <SyncStatus status={c.props.status as "offline"} onRetry={() => {}} />,
  "tab-bar": (c) => {
    const item = (label: string) => ({ label, href: `#${label.toLowerCase()}`, icon: <span aria-hidden="true">•</span>, current: label === c.props.current || undefined });
    return <TabBar label={String(c.props.label)} items={split(c.slots!.items!).map(item)} accessory={c.slots!.accessory ? item(c.slots!.accessory) : undefined} />;
  },
  message: (c) => (
    <Message
      role={(c.props.role as "user") ?? "assistant"}
      name={String(c.props.name)}
      time={c.props.time as string | undefined}
      failed={c.props.failed === true ? { onRetry: () => {} } : undefined}
    >
      {c.slots!.text}
    </Message>
  ),
  "message-list": (c) => (
    <MessageList label={String(c.props.label)} hasOlder={c.props.hasOlder === true}>
      {split(c.slots!.messages!).map((entry) => {
        const [key, rest] = entry.split(": ");
        const [name, time, text, mine] = rest!.split(" | ");
        return (
          <Message key={key} role={mine ? "user" : "assistant"} name={name!} time={time}>
            {text}
          </Message>
        );
      })}
    </MessageList>
  ),
  "conversation-list": (c) => (
    <ConversationList
      label={String(c.props.label)}
      selectedId={c.props.selectedId as string | undefined}
      empty={c.props.empty as string | undefined}
      onSelect={() => {}}
      items={
        c.slots
          ? split(c.slots.rows!).map((entry) => {
              const [id, rest] = entry.split(": ");
              const [title, time, preview, unread] = rest!.split(" | ");
              return { id: id!, title: title!, time, preview, unread: unread === "unread" || undefined };
            })
          : []
      }
    />
  ),
  reorderable: (c) => (
    <Reorderable
      label={String(c.props.label)}
      disabled={c.props.disabled === true}
      disabledReason={c.props.disabledReason as string | undefined}
      items={c.slots!.rows!.split(", ").map((label) => ({ id: label, label }))}
    />
  ),
  "swipe-actions": (c) => {
    const actions = (list: unknown) => String(list).split(", ").map((label) => ({ label, tone: c.props.tone as "destructive" | undefined, onClick: () => {} }));
    return (
      <SwipeActions
        label={String(c.props.label)}
        actionsLabel={c.props.actionsLabel as string | undefined}
        leading={c.props.leading ? actions(c.props.leading) : undefined}
        trailing={c.props.trailing ? actions(c.props.trailing) : undefined}
      >
        <button data-slot="content">{c.slots!.content}</button>
      </SwipeActions>
    );
  },
  table: (c) => {
    const columns = String(c.props.columns).split(", ");
    const sortable = String(c.props.sortable ?? "").split(", ");
    const rows = c.slots ? split(c.slots.rows!).map((row) => Object.fromEntries(row.split(" | ").map((cell, i) => [columns[i]!, cell]))) : [];
    return (
      <Table
        caption={String(c.props.caption)}
        hideCaption={c.props.hideCaption === true}
        empty={c.props.empty as string | undefined}
        columns={columns.map((header) => ({ key: header, header, sortable: sortable.includes(header) || undefined }))}
        rows={rows}
        rowKey={columns[0]!}
        rowHref={c.props.rowHref === true ? (row) => `#${row[columns[0]!]}` : undefined}
        defaultSort={c.props.sortedBy ? { key: String(c.props.sortedBy), direction: c.props.sortDirection as "descending" } : undefined}
      />
    );
  },
  sidebar: (c) => {
    const button = (entry: string) => {
      const badge = /^(.*) \(badge (\d+)\)$/.exec(entry);
      return { label: badge ? badge[1]! : entry, badge: badge?.[2], onClick: () => {} };
    };
    const sections: SidebarSection[] = split(c.slots!.sections!).map((entry) => {
      const labelled = /^([^:]+): (.*)$/.exec(entry);
      return labelled ? { label: labelled[1]!, items: [button(labelled[2]!)] } : { items: [button(entry)] };
    });
    return (
      <Sidebar
        label={String(c.props.label)}
        sections={sections}
        collapsible={false}
        collapsed={c.props.collapsed === true ? true : undefined}
        header={c.slots!.header ? <a href="#top" data-slot="header">{c.slots!.header}</a> : undefined}
      />
    );
  },
};

const specs: Record<string, Spec> = { button: buttonSpec as Spec, sidebar: sidebarSpec as Spec, tabs: tabsSpec as Spec,
  checkbox: checkboxSpec as Spec,
  switch: switchSpec as Spec,
  "text-field": textFieldSpec as Spec,
  "message": messageSpec as Spec,
  "message-list": messageListSpec as Spec,
  "conversation-list": conversationListSpec as Spec,
  "reorderable": reorderableSpec as Spec,
  "swipe-actions": swipeActionsSpec as Spec,
  "table": tableSpec as Spec,
  "avatar": avatarSpec as Spec,
  "badge": badgeSpec as Spec,
  "card": cardSpec as Spec,
  "centered": centeredSpec as Spec,
  "composer": composerSpec as Spec,
  "description-list": descriptionListSpec as Spec,
  "field": fieldSpec as Spec,
  "item": itemSpec as Spec,
  "page": pageSpec as Spec,
  "item-group": itemGroupSpec as Spec,
  "page-header": pageHeaderSpec as Spec,
  "progress": progressSpec as Spec,
  "reaction": reactionSpec as Spec,
  "reaction-bar": reactionBarSpec as Spec,
  "reaction-ring": reactionRingSpec as Spec,
  "segmented-control": segmentedControlSpec as Spec,
  "select": selectSpec as Spec,
  "separator": separatorSpec as Spec,
  "skeleton": skeletonSpec as Spec,
  "spinner": spinnerSpec as Spec,
  "sync-status": syncStatusSpec as Spec,
  "tab-bar": tabBarSpec as Spec,
  "tab-view": tabViewSpec as Spec,
  "tab": tabSpec as Spec,
  "update-surface": updateSurfaceSpec as Spec,
};

/** The components whose cases this file renders. Add a component here with its renderer, never skip one. */
const covered = ["button", "sidebar", "tabs", "checkbox", "switch", "text-field", "message", "message-list", "conversation-list", "reorderable", "swipe-actions", "table", "avatar", "badge", "card", "centered", "composer", "description-list", "field", "item", "item-group", "page", "page-header", "progress", "reaction", "reaction-bar", "reaction-ring", "segmented-control", "select", "separator", "skeleton", "spinner", "sync-status", "tab-bar", "tab-view", "tab", "update-surface"];

const roots: Root[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  document.body.replaceChildren();
});

function nameOf(element: Element): string {
  const labelledby = element.getAttribute("aria-labelledby");
  if (labelledby) return labelledby.split(/\s+/).map((id) => nameOf(document.getElementById(id)!)).join(" ").replace(/\s+/g, " ").trim();
  const labels = (element as HTMLInputElement).labels;
  if (labels?.length && !element.getAttribute("aria-label")) return nameOf(labels[0]!);
  const clone = element.cloneNode(true) as Element;
  clone.querySelectorAll("[hidden], [aria-hidden='true']").forEach((hidden) => hidden.remove());
  return (element.getAttribute("aria-label") ?? clone.textContent ?? "").replace(/\s+/g, " ").trim();
}

/** core's names end ", required"; web states it with aria-required and keeps the label text alone as the name (AGENTS.md: required marker). */
function webStop(stop: Stop, element?: Element): Stop {
  if (!stop.name?.endsWith(", required")) return stop;
  if (element) {
    const required = element.getAttribute("aria-required") === "true" || (element as HTMLInputElement).required === true;
    expect(required, `${stop.name}: the control is marked required`).toBe(true);
  }
  return { ...stop, name: stop.name.slice(0, -", required".length) };
}

function describeStop(element: Element, expected: Stop): Stop {
  if (expected.slot) return { slot: element.closest('[role="tabpanel"]') ? "panel" : (element.closest("[data-slot]")?.getAttribute("data-slot") ?? "none") };
  const role = element.getAttribute("role") ?? (element.tagName === "INPUT" ? (["checkbox", "radio"].includes((element as HTMLInputElement).type) ? (element as HTMLInputElement).type : "textbox") : element.tagName === "TEXTAREA" ? "textbox" : undefined) ?? (element.tagName === "A" ? "link" : "button");
  const mapped = role === "tab" || role === "link" || role === "radio" || role === "combobox" ? "button" : role === "switch" ? "checkbox" : role;
  let name = nameOf(element);
  const described = element.getAttribute("aria-describedby");
  if (described && expected.name?.startsWith("Reorder") && expected.name.includes(",")) name += `, ${described.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" ").trim()}`;
  const sort = element.closest("[aria-sort]")?.getAttribute("aria-sort");
  if (sort === "ascending" || sort === "descending") name += `, sorted ${sort}`;
  // A message is an article named by its author and time; core's name goes on with its words.
  if (element.matches("article:not([role])")) return { role: "listitem", name: `${name}, ${element.querySelector("[data-ouro-message-content]")!.textContent!.trim()}` };
  if (expected.role === "listitem" && element.closest("li")) {
    const parts = [...element.querySelectorAll("*")].filter((node) => node.children.length === 0 && node.textContent?.trim() && !node.closest("[aria-hidden='true']")).map((node) => node.textContent!.trim());
    return { role: "listitem", name: [...parts, ...(element.getAttribute("aria-current") ? ["current"] : [])].join(", ") };
  }
  return { role: mapped, name };
}

describe("core's HX component cases", () => {
  it("renders every covered component and no spec outside the list", () => {
    expect(Object.keys(renderers).sort()).toEqual([...covered].sort());
    for (const name of covered) {
      expect(specs[name]!.cases.length, `${name} has cases`).toBeGreaterThan(0);
      expect(specs[name]!.cases.every((c) => Array.isArray(c.focusOrder)), `${name} cases carry a focusOrder`).toBe(true);
    }
  });

  for (const name of covered) {
    for (const c of specs[name]!.cases) {
      it(`${name}/${c.id} takes focus in the order core declares, forwards and back`, async () => {
        await (name === "tab-bar" ? page.viewport(390, 800) : page.viewport(1024, 800));
        const host = document.createElement("div");
        const before = document.createElement("button");
        const after = document.createElement("button");
        document.body.append(before, host, after);
        const root = createRoot(host);
        roots.push(root);
        await act(async () => root.render(renderers[name]!(c)));

        const expected = specs[name]!.platforms?.web?.focusOrder?.[c.id] ?? c.focusOrder!;
        if (name === "reaction-ring" && c.props.open === true && c.props.disabled !== true) {
          // The content slot contains multiple stops, and the modal keeps focus inside its portal.
          const stops = expected.flatMap((stop) => stop.slot === "content"
            ? c.slots!.content!.split(", ").map((label) => ({ role: "button", name: label }))
            : [stop]);
          await expect.poll(() => document.querySelector('[role="dialog"]')).not.toBeNull();
          const dialog = document.querySelector('[role="dialog"]')!;
          await expect.poll(() => document.activeElement && describeStop(document.activeElement, stops[0]!)).toEqual(stops[0]);
          for (const stop of stops) {
            expect(dialog.contains(document.activeElement)).toBe(true);
            expect(describeStop(document.activeElement!, stop)).toEqual(stop);
            await pressTab();
          }
          expect(describeStop(document.activeElement!, stops[0]!)).toEqual(stops[0]);
          for (const stop of [...stops].reverse()) {
            await pressTab({ shift: true });
            expect(dialog.contains(document.activeElement)).toBe(true);
            expect(describeStop(document.activeElement!, stop)).toEqual(stop);
          }
          return;
        }
        before.focus();
        const forward: Stop[] = [];
        for (const stop of expected) {
          await pressTab();
          expect(host.contains(document.activeElement), `${c.id}: a stop for ${JSON.stringify(stop)} inside the component, got ${document.activeElement?.outerHTML.slice(0, 160)}`).toBe(true);
          webStop(stop, document.activeElement!);
          forward.push(describeStop(document.activeElement!, stop));
        }
        expect(JSON.stringify(forward)).toEqual(JSON.stringify(expected.map((stop) => (stop.slot ? { slot: stop.slot } : webStop(stop)))));
        await pressTab();
        expect(document.activeElement).toBe(after);

        await pressTab({ shift: true });
        for (const stop of [...expected].reverse()) {
          expect(describeStop(document.activeElement!, stop)).toEqual(stop.slot ? { slot: stop.slot } : webStop(stop));
          await pressTab({ shift: true });
        }
        expect(document.activeElement).toBe(before);
      });
    }
  }

  it("button: Enter and Space press it", async () => {
    const onClick = vi.fn();
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(<Button onClick={onClick}>Add to list</Button>));
    await pressTab();
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard(" ");
    expect(onClick).toHaveBeenCalledTimes(2);
  });
});

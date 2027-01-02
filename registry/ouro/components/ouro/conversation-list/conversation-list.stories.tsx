import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ReactNode } from "react";
import { Avatar } from "@/registry/ouro/components/ouro/avatar/avatar";
import { Badge } from "@/registry/ouro/components/ouro/badge/badge";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import {
  ConversationList,
  type ConversationListItem,
  type ConversationListSection,
} from "@/registry/ouro/components/ouro/conversation-list/conversation-list";
import { EmojiText, type EmojiCatalogue } from "@/registry/ouro/components/ouro/emoji/emoji";

// Layout here uses inline styles and the theme's CSS variables (shadcn's names).

/** A themed panel. It follows the page's scheme (the `.dark` class on the root). */
function Surface({ children, width = 380 }: { children: ReactNode; width?: number }) {
  return (
    <div
      style={{
        background: "var(--background)",
        color: "var(--foreground)",
        border: "1px solid var(--border)",
        borderRadius: "calc(var(--radius) + 4px)",
        padding: "var(--ouro-gap-min)",
        maxWidth: width,
      }}
    >
      {children}
    </div>
  );
}

const conversations: ConversationListItem[] = [
  { id: "trail", title: "Trail crew", subtitle: "Weekend hikes", preview: "Meet at the north gate at eight.", time: "9:41", unread: true },
  { id: "ana", title: "Ana Lind", preview: "The engine notes are attached.", time: "8:15" },
  { id: "garden", title: "Garden club", preview: "Seed swap moved to Sunday.", time: "Tue", badges: <Badge variant="soft">Muted</Badge> },
  { id: "grace", title: "Grace Hopper", preview: "Found the bug: a moth in relay 70.", time: "Mon", unread: true },
];

function Controlled({ density }: { density?: "comfortable" | "compact" }) {
  const [openId, setOpenId] = useState<string | null>("ana");
  return (
    <Surface>
      <ConversationList label="Conversations" items={conversations} selectedId={openId} onSelect={setOpenId} density={density} />
    </Surface>
  );
}

const meta = {
  title: "Chat/ConversationList",
  component: ConversationList,
  parameters: { layout: "padded" },
  args: { label: "Conversations", items: conversations, selectedId: "ana", onSelect: () => {} },
  argTypes: {
    density: { control: "inline-radio", options: ["comfortable", "compact"] },
  },
} satisfies Meta<typeof ConversationList>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Try every prop. */
export const Playground: Story = {
  render: (args) => (
    <Surface>
      <ConversationList {...args} />
    </Surface>
  ),
};

/** Choose a conversation by click, tap, or the arrow keys and Enter: its row stays highlighted. */
export const Selectable: Story = {
  render: () => <Controlled />,
};

/** `density="compact"` drops the preview line for a narrow sidebar. */
export const Compact: Story = {
  render: () => <Controlled density="compact" />,
};

/** With no conversations, the `empty` message shows. */
export const Empty: Story = {
  render: () => (
    <Surface>
      <ConversationList label="Conversations" items={[]} empty="Start a conversation to see it here." onSelect={() => {}} />
    </Surface>
  ),
};

/** A pin, named for screen readers. */
const pinned = (
  <svg role="img" aria-label="Pinned" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M6 2.5h4M7 2.5v4L4.5 9h7L9 6.5v-4M8 9v4.5" />
  </svg>
);
/** A bell with a line through it: the conversation's notifications are off. */
const muted = (
  <svg role="img" aria-label="Muted" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4.5 11.5V7a3.5 3.5 0 0 1 6-2.45M11.5 7v4.5h-7M6.5 13.5h3M2.5 2.5l11 11" />
  </svg>
);
const mention = (
  <Badge tone="destructive" role="img" aria-label="Mentions you">
    @
  </Badge>
);

const chatSections: ConversationListSection[] = [
  { id: "pinned", title: "Pinned" },
  { id: "recent", title: "Recent", note: "you posted here lately" },
  { id: "quiet", title: "Quiet", defaultOpen: false },
];

const chats: ConversationListItem[] = [
  { id: "notes", title: "Notes to self", preview: "Bring the slides on Friday.", time: "Mon", status: pinned, section: "pinned" },
  {
    id: "standup",
    title: "Morning standup",
    preview: "Fen: Shipped the settings page.",
    time: "9:27",
    mark: (
      <Badge tone="warning" variant="outline">
        in 10 min
      </Badge>
    ),
    section: "pinned",
  },
  {
    id: "design",
    title: "Design reviews",
    where: "Lantern Labs",
    preview: "Odile: Can you sign off on the mockups?",
    time: "9:12",
    unread: true,
    mark: mention,
    section: "recent",
  },
  {
    id: "mira",
    title: "Mira Okonkwo",
    avatar: <Avatar name="Mira Okonkwo" alt="" size="sm" />,
    preview: "Thanks, merged. The preview link is in the pull request.",
    time: "8:40",
    unread: true,
    section: "recent",
  },
  {
    id: "halden",
    title: "Halden",
    nameTag: "AI agent",
    avatar: <Avatar name="Halden" alt="" size="sm" shape="agent" />,
    preview: "I'll post the summary of the launch notes by 4:00.",
    time: "8:52",
    section: "recent",
  },
  {
    id: "offsite",
    title: "Juno, Ravi and Tess",
    preview: "You: See you all at the offsite.",
    time: "Tue",
    section: "recent",
  },
  { id: "pricing", title: "Pricing page", where: "Lantern Labs", preview: "Tobias: Can we move our sync to after lunch?", time: "Mon", status: muted, section: "quiet" },
  { id: "garden2", title: "Garden club", preview: "Seed swap moved to Sunday.", time: "Sep 30", unread: true, section: "quiet" },
];

function Chats({ filter }: { filter?: "unread" }) {
  const [openId, setOpenId] = useState<string | null>("mira");
  const rows = filter === "unread" ? chats.filter((chat) => chat.unread).map(({ section: _section, ...chat }) => chat) : chats;
  return (
    <Surface width={filter ? 300 : 380}>
      <ConversationList label={filter ? "Unread chats" : "Chats"} items={rows} sections={filter ? undefined : chatSections} selectedId={openId} onSelect={setOpenId} />
    </Surface>
  );
}

/**
 * A chat app's list: sections with headers that open and close (Quiet starts closed, with a dot for its unread
 * row), a channel's team after its title, a pin and a muted bell before titles, a mention and a meeting about to
 * start as each row's mark, and avatars the app passes in, among them an AI agent's tile with its "AI agent" name
 * tag. Tab reaches the list once, on the open chat.
 */
export const Sections: Story = {
  parameters: { screenshot: { name: "conversation-list-sections" } },
  render: () => <Chats />,
};

/** The same rows filtered to the unread ones, with no sections, in a narrower list: each row keeps its time and mark, and long previews end in an ellipsis. */
export const Filtered: Story = {
  render: () => <Chats filter="unread" />,
};

// Made-up image emoji, drawn here, for names and messages that hold emoji.
const svg = (body: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${body}</svg>`)}`;
const emoji: EmojiCatalogue = {
  categories: [
    {
      id: "symbols",
      label: "Symbols",
      items: [
        { id: "rocket", name: "Rocket", text: "🚀", src: svg('<path d="M16 3c6 4 8 11 6 18h-12C8 14 10 7 16 3z" fill="#7c5cff"/><circle cx="16" cy="13" r="3" fill="#fff"/><path d="M12 22l-3 6 5-3zm8 0 3 6-5-3z" fill="#e8435a"/>') },
        { id: "party", name: "Party popper", text: "🎉", src: svg('<path d="M5 28 12 9l11 11z" fill="#ffb400"/><circle cx="22" cy="6" r="2" fill="#e8435a"/><circle cx="27" cy="12" r="2" fill="#2bb673"/>') },
        { id: "fern", name: "Fern", text: "🌿", src: svg('<path d="M16 29V5" stroke="#2f7d4f" stroke-width="2"/><path d="M16 10q-6-1-8-5q6 0 8 5zm0 0q6-1 8-5q-6 0-8 5zm0 7q-7-1-10-5q7 0 10 5zm0 0q7-1 10-5q-7 0-10 5z" fill="#4caf73"/>') },
      ],
    },
  ],
};
const drawn = (text: string) => <EmojiText text={text} catalogue={emoji} />;
/** A row whose title and where hold emoji: drawn as pictures, with the name as text beside them. */
const withEmoji = (id: string, name: string, where: string, preview: string, time: string): ConversationListItem => ({
  id,
  name,
  title: drawn(name),
  where: drawn(where),
  preview: drawn(preview),
  time,
  // The avatar's initials come from the name's words, without its emoji.
  avatar: <Avatar name={name.replace(/\s*\p{Extended_Pictographic}/gu, "")} alt="" size="sm" />,
});

/**
 * `title` and `where` take content, as `preview` does: here `EmojiText` draws their emoji as an
 * app's own pictures, while `name` gives the title as text for screen readers.
 */
export const EmojiInTitles: Story = {
  render: () => (
    <Surface>
      <ConversationList
        label="Conversations"
        items={[
          withEmoji("launch", "Launch team 🚀", "Fernwood 🌿", "Shipped the notes 🎉", "9:41"),
          withEmoji("wins", "Friday wins 🎉", "Fernwood", "Three demos today", "Tue"),
          { id: "ana", title: "Ana Lind", preview: "The engine notes are attached.", time: "Mon" },
        ]}
        onSelect={() => {}}
      />
    </Surface>
  ),
};

/**
 * An activity feed: the title names the person, `context` says what happened and where on its
 * own line, so the place is never cut off, and the preview gives the message.
 */
export const Activity: Story = {
  render: () => (
    <Surface>
      <ConversationList
        label="Activity"
        items={[
          { id: "mention", title: "Noor Example", context: "mentioned you in Design reviews", preview: "Can you sign off on the mockups?", time: "1:02 PM", unread: true },
          { id: "thread", title: "Alex Example", context: "posted in a thread you follow", preview: "Looks great to me.", time: "12:57 PM", unread: true },
          { id: "reaction", title: "Alex Example", context: "reacted in Launch planning", preview: "Thanks, both. Can we ship and review on Friday?", time: "12:43 PM" },
          { id: "reply", title: "Riley Example", context: "replied in Design reviews", preview: "Same here, see you at the review.", time: "12:27 PM" },
        ]}
        onSelect={() => {}}
      />
    </Surface>
  ),
};

/** A row with a `draft`, a reply started and not sent, shows "Draft:" and its first words in place of the preview. */
export const Drafts: Story = {
  render: () => (
    <Surface>
      <ConversationList
        label="Conversations"
        items={[
          { id: "launch", title: "Launch planning", preview: "Ship it Friday.", draft: "Can we move the review to Thursday so", time: "9:41" },
          { id: "ana", title: "Ana Lind", preview: "The engine notes are attached.", time: "8:15", unread: true },
          { id: "garden", title: "Garden club", preview: "Seed swap moved to Sunday.", draft: "I can bring tomato seedlings", time: "Tue" },
        ]}
        selectedId="ana"
        onSelect={() => {}}
      />
    </Surface>
  ),
};

/**
 * Each row's own menu: right-click a row, press it long on a phone, or Shift+F10 or the Menu key on the focused row. Focus
 * goes back to the row as it closes. A row without one keeps the browser's own menu.
 */
function RowMenus() {
  const [chats, setChats] = useState([
    { id: "trail", title: "Trail crew", preview: "Meet at the north gate at eight.", time: "9:41", unread: true, pinned: true },
    { id: "ana", title: "Ana Lind", preview: "The engine notes are attached.", time: "8:15", unread: false, pinned: false },
    { id: "garden", title: "Garden club", preview: "Seed swap moved to Sunday.", time: "Tue", unread: false, pinned: false },
  ]);
  const change = (id: string, fields: Partial<(typeof chats)[number]>) => setChats((all) => all.map((chat) => (chat.id === id ? { ...chat, ...fields } : chat)));
  return (
    <Surface>
      <ConversationList
        label="Conversations"
        sections={[
          { id: "pinned", title: "Pinned" },
          { id: "recent", title: "Recent" },
        ]}
        items={chats.map(({ pinned, ...chat }) => ({
          ...chat,
          section: pinned ? "pinned" : "recent",
          menu: [
            { label: chat.unread ? "Mark as read" : "Mark as unread", onClick: () => change(chat.id, { unread: !chat.unread }) },
            { label: pinned ? "Unpin" : "Pin", onClick: () => change(chat.id, { pinned: !pinned }) },
          ],
        }))}
        selectedId="ana"
        onSelect={() => {}}
      />
    </Surface>
  );
}

function ReorderableSections() {
  const [sections, setSections] = useState([
    { id: "pinned", title: "Pinned" },
    { id: "favorites", title: "Favorites", reorderable: true },
    { id: "projects", title: "Projects", reorderable: true },
  ]);
  return (
    <Surface>
      <ConversationList
        label="Conversations"
        sections={sections}
        onSectionsReorder={(ids) => setSections((all) => [...all.filter((section) => !section.reorderable), ...ids.map((id) => all.find((section) => section.id === id)!)])}
        items={[
          { id: "trail", title: "Trail crew", preview: "Meet at the north gate at eight.", time: "9:41", unread: true, section: "pinned" },
          { id: "ana", title: "Ana Lind", preview: "The engine notes are attached.", time: "8:15", unread: false, section: "favorites" },
          { id: "garden", title: "Garden club", preview: "Seed swap moved to Sunday.", time: "Tue", unread: false, section: "projects" },
        ]}
        selectedId="ana"
        onSelect={() => {}}
      />
    </Surface>
  );
}

/** The person's own sections, Favorites and Projects, move by dragging their headers or by the grip button beside each; Pinned stays put. */
export const ReorderableSectionHeaders: Story = {
  render: () => <ReorderableSections />,
};

function RowsIntoSections() {
  const [where, setWhere] = useState<Record<string, string>>({ trail: "pinned", ana: "favorites", garden: "recent", grace: "recent" });
  return (
    <Surface>
      <ConversationList
        label="Conversations"
        sections={[
          { id: "pinned", title: "Pinned" },
          { id: "favorites", title: "Favorites", acceptsItems: true },
          { id: "projects", title: "Projects", acceptsItems: true },
          { id: "recent", title: "Recent" },
        ]}
        items={[
          { id: "trail", title: "Trail crew", preview: "Meet at the north gate at eight.", time: "9:41", unread: true },
          { id: "ana", title: "Ana Lind", preview: "The engine notes are attached.", time: "8:15" },
          { id: "design", title: "Design review", preview: "Mockups are in the folder.", time: "Wed" },
          { id: "garden", title: "Garden club", preview: "Seed swap moved to Sunday.", time: "Tue" },
          { id: "grace", title: "Grace Hopper", preview: "Found the bug: a moth in relay 70.", time: "Mon" },
        ].map((chat) => ({ ...chat, section: where[chat.id] ?? "projects" }))}
        onItemMove={(id, section) => setWhere((all) => ({ ...all, [id]: section }))}
        selectedId="ana"
        onSelect={() => {}}
      />
    </Surface>
  );
}

/** Drag a row with a mouse onto Favorites or Projects, its header or any of its rows, to move it there; the section it would land in lights up, and Escape puts it back. Pinned and Recent take no rows. */
export const MoveRowsIntoSections: Story = {
  render: () => <RowsIntoSections />,
};

/** A row's menu, open from a right-click on "Ana Lind". */
export const RowMenu: Story = {
  render: () => <RowMenus />,
  play: async ({ canvasElement }) => {
    const row = [...canvasElement.querySelectorAll<HTMLElement>('[data-ouro-part="row"]')].find((button) => button.textContent?.includes("Ana Lind"))!;
    const box = row.getBoundingClientRect();
    row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: box.left + 40, clientY: box.top + box.height / 2 }));
    await new Promise<void>((resolve) => {
      const check = () => (document.querySelector('[role="menu"]') ? resolve() : requestAnimationFrame(check));
      check();
    });
  },
};


/** A section header's own menu, open from its "…" button: Rename and Delete for a section the person made. */
export const SectionMenu: Story = {
  render: () => (
    <Surface>
      <ConversationList
        label="Conversations"
        sections={[
          { id: "team", title: "My team", menu: [{ label: "Rename", onClick: () => {} }, { label: "Delete", tone: "destructive", onClick: () => {} }] },
          { id: "recent", title: "Recent" },
        ]}
        items={[
          { id: "trail", title: "Trail crew", preview: "Meet at the north gate at eight.", time: "9:41", section: "team" },
          { id: "ana", title: "Ana Lind", preview: "The engine notes are attached.", time: "8:15", section: "recent" },
        ]}
        selectedId="trail"
        onSelect={() => {}}
      />
    </Surface>
  ),
  play: async ({ canvasElement }) => {
    const more = canvasElement.querySelector<HTMLElement>('[data-ouro-part="more"]')!;
    more.click();
    await new Promise<void>((resolve) => {
      const check = () => (document.querySelector('[role="menu"]') ? resolve() : requestAnimationFrame(check));
      check();
    });
  },
};

/** A 16px line icon, drawn for the stories. */
const glyph = (d: string) => (
  <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);
const archiveGlyph = glyph("M2.5 3.5h11v2.5h-11zM3.5 6v6.5h9V6M6.5 8.5h3");
const deleteGlyph = glyph("M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5");
const flagGlyph = glyph("M4 14V2.5M4 3h7.5L10 5.5 11.5 8H4");
const readGlyph = glyph("M2.5 4h11v8h-11zM2.5 4.5 8 8.5l5.5-4");
const flagged = (
  <svg role="img" aria-label="Flagged" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 14V2.5M4 3h7.5L10 5.5 11.5 8H4" />
  </svg>
);

function Triage() {
  const [mail, setMail] = useState([
    { id: "jordan", title: "Jordan Lee", context: "Quarterly numbers", preview: "The deck is in the shared folder, with notes.", time: "9:41", unread: true, flagged: false },
    { id: "alex", title: "Alex Rivera", context: "Lunch on Friday?", preview: "The new place by the river opens at noon.", time: "9:12", unread: false, flagged: true },
    { id: "sam", title: "Sam Patel", context: "Design review moved", preview: "Thursday at two works better for the team.", time: "Tue", unread: true, flagged: false },
    { id: "riley", title: "Riley Chen", context: "Trip photos", preview: "Here are the shots from the coast.", time: "Mon", unread: false, flagged: false },
  ]);
  const [openId, setOpenId] = useState<string | null>("alex");
  const change = (id: string, fields: Partial<(typeof mail)[number]>) => setMail((all) => all.map((one) => (one.id === id ? { ...one, ...fields } : one)));
  const remove = (id: string) => setMail((all) => all.filter((one) => one.id !== id));
  const action = (label: string, icon: ReactNode, onClick: () => void, pressed?: boolean) => (
    <Button variant="plain" tone="secondary" size="sm" aria-label={label} aria-pressed={pressed} onClick={onClick}>
      {icon}
    </Button>
  );
  return (
    <Surface width={420}>
      <ConversationList
        label="Inbox"
        items={mail.map(({ flagged: isFlagged, ...one }) => ({
          ...one,
          timeOnTitle: true,
          status: isFlagged ? flagged : undefined,
          actions: (
            <>
              {action("Archive", archiveGlyph, () => remove(one.id))}
              {action("Delete", deleteGlyph, () => remove(one.id))}
              {action("Flag", flagGlyph, () => change(one.id, { flagged: !isFlagged }), isFlagged)}
              {action(one.unread ? "Mark as read" : "Mark as unread", readGlyph, () => change(one.id, { unread: !one.unread }))}
            </>
          ),
          menu: [{ label: "Move to Archive", onClick: () => remove(one.id) }],
        }))}
        selectedId={openId}
        onSelect={setOpenId}
      />
    </Surface>
  );
}

/**
 * A mail list's quick actions: point at a row, or reach it with the arrow keys, and Archive, Delete, Flag and Mark as
 * read float at its end over the time, with the row's more button after them. Press Right on a row to reach them,
 * Left or Escape to go back. Nothing moves as they show, and a press on one leaves the open message as it was.
 */
export const QuickActions: Story = {
  parameters: { conformance: { notOfferedAgain: { "conversation-list/more More options for Riley Chen": "archiving the conversation takes its row away, with this button" } } },
  render: () => <Triage />,
};

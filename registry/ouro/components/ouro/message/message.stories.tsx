import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ReactNode } from "react";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Avatar } from "@/registry/ouro/components/ouro/avatar/avatar";
import { CodeBlock } from "@/registry/ouro/components/ouro/code-block/code-block";
import { EmojiText, type EmojiCatalogue } from "@/registry/ouro/components/ouro/emoji/emoji";
import { Lightbox } from "@/registry/ouro/components/ouro/lightbox/lightbox";
import { Link } from "@/registry/ouro/components/ouro/link/link";
import { Attachment } from "@/registry/ouro/components/ouro/message/attachment";
import { Message, type MessageAction, type MessageBubble } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { ThreadSummary } from "@/registry/ouro/components/ouro/message/thread-summary";
import { ReactionBar, type Reaction, type ReactionOption } from "@/registry/ouro/components/ouro/reaction-bar/reaction-bar";
import { Table } from "@/registry/ouro/components/ouro/table/table";
import { OuroProvider } from "@/registry/ouro/lib/ouro/ouro-provider";

// Layout here uses inline styles and the theme's CSS variables (shadcn's names).

/** A themed panel. It follows the page's scheme (the `.dark` class on the root). */
function Surface({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        background: "var(--background)",
        color: "var(--foreground)",
        border: "1px solid var(--border)",
        borderRadius: "calc(var(--radius) + 4px)",
        padding: 16,
        display: "grid",
        gap: 16,
        maxWidth: 640,
      }}
    >
      {children}
    </div>
  );
}

const meta = {
  title: "Chat/Message",
  component: Message,
  parameters: { layout: "padded" },
  args: { role: "assistant", name: "Ouro", children: "Rest the dough for an hour, covered, somewhere warm." },
  argTypes: {
    role: { control: "inline-radio", options: ["user", "assistant", "system"] },
  },
} satisfies Meta<typeof Message>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Try every prop. */
export const Playground: Story = {
  render: (args) => (
    <Surface>
      <Message {...args} />
    </Surface>
  ),
};

/** The three roles: the app's note centered, the user's message at the end, the assistant's at the start. */
export const Roles: Story = {
  parameters: { screenshot: { name: "message-roles" } },
  render: () => (
    <Surface>
      <Message role="system" name="Ouro">
        Ana started a conversation
      </Message>
      <Message role="user" name="Ana Lind">
        How long should the dough rest?
      </Message>
      <Message role="assistant" name="Ouro">
        About an hour, covered, somewhere warm. It is ready when it has doubled and springs back slowly when you press it.
      </Message>
    </Surface>
  ),
};

/** A reply still being written: the typing indicator, then partial text. */
export const Streaming: Story = {
  render: () => (
    <Surface>
      <Message role="assistant" name="Ouro" streaming />
      <Message role="assistant" name="Ouro" streaming>
        About an hour, covered
      </Message>
    </Surface>
  ),
};

const launchTasks = [
  { task: "Launch post", owner: "Mara Quill", status: "Waiting on the final copy", channel: "Announcements", due: "Friday" },
  { task: "Demo video", owner: "Jonah Vale", status: "Recording", channel: "Engineering", due: "Thursday" },
];

/**
 * A table and a line of code wider than the bubble scroll sideways. Shown at a phone's width.
 */
export const WideContent: Story = {
  render: () => (
    <Surface>
      <div style={{ maxWidth: 360, minWidth: 0 }}>
        <Message variant="chat" role="assistant" name="Mara Quill" time="9:41 AM">
          <Table
            caption="Launch tasks"
            rows={launchTasks}
            rowKey="task"
            columns={[
              { key: "task", header: "Task" },
              { key: "owner", header: "Owner" },
              { key: "status", header: "Status" },
              { key: "channel", header: "Channel" },
              { key: "due", header: "Due" },
            ]}
          />
          <CodeBlock language="bash" code="curl https://api.example.com/v1/launches?status=waiting&owner=mara" />
        </Message>
      </div>
    </Surface>
  ),
};

/** Files sent with a message, under the bubble. */
export const WithAttachments: Story = {
  render: () => (
    <Surface>
      <Message
        role="user"
        name="Ana Lind"
        attachments={
          <>
            <Attachment name="crumb.jpg" size={348_160} contentType="image/jpeg" href="#crumb" />
            <Attachment name="recipe.pdf" size={2048} href="#recipe" />
          </>
        }
      >
        Here is my crumb. Too dense?
      </Message>
    </Surface>
  ),
};

/** Stroke icons for the stories' actions, drawn here so the stories need no icon package. */
function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

const quick: ReactionOption[] = [
  { key: "like", label: "Like", emoji: "👍" },
  { key: "heart", label: "Heart", emoji: "❤️" },
  { key: "laugh", label: "Laugh", emoji: "😄" },
];

function toggle(list: Reaction[], key: string): Reaction[] {
  const found = list.find((reaction) => reaction.key === key);
  if (!found) return [...list, { ...quick.find((option) => option.key === key)!, count: 1, mine: true }];
  return list
    .map((reaction) => (reaction.key === key ? { ...reaction, count: reaction.count + (reaction.mine ? -1 : 1), mine: !reaction.mine } : reaction))
    .filter((reaction) => reaction.count > 0);
}

/** The actions every story message offers: a quick Like, Reply, and a menu with the rest. */
function actionsFor(react: (key: string) => void, reply: () => void): readonly MessageAction[] {
  return [
    { key: "like", label: "Like", icon: "👍", onClick: () => react("like") },
    { key: "reply", label: "Reply", icon: <Icon d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />, onClick: reply },
  ];
}

const menu = [
  { label: "Copy text", icon: <Icon d="M8 8h11v11H8zM5 16V5h11" />, onClick: () => {} },
  { label: "Copy link", icon: <Icon d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1" />, onClick: () => {} },
  { type: "separator" as const },
  { label: "Edit", disabled: true },
  { label: "Delete", tone: "destructive" as const, disabled: true },
];

function ChatConversation({ bubble = "filled" }: { bubble?: MessageBubble }) {
  const [reactions, setReactions] = useState<Reaction[]>([{ key: "heart", label: "Heart", emoji: "❤️", count: 2 }]);
  const [replying, setReplying] = useState("");
  const react = (key: string) => setReactions((current) => toggle(current, key));
  const actions = actionsFor(react, () => setReplying("Replying to Mara Quill"));
  return (
    <Surface>
      <MessageList label="Chat with Mara Quill and Theo Brandt" timeDividers={false} style={{ height: 476 }}>
        <Message variant="chat" bubble={bubble} role="assistant" name="Mara Quill" presence="available" presenceLabel="Available" time="9:41 AM" dateTime="2026-05-04T09:41" actions={actions} menu={menu}>
          Morning! The venue confirmed the long table for Friday.
        </Message>
        <Message variant="chat" bubble={bubble} role="assistant" name="Mara Quill" time="9:41 AM" dateTime="2026-05-04T09:41" continued actions={actions} menu={menu}>
          Can someone bring the extension cord for the projector?
        </Message>
        <Message
          variant="chat" bubble={bubble}
          role="assistant"
          name="Theo Brandt"
          avatar={<Avatar name="Theo Brandt" alt="" size="sm" presence="away" presenceLabel="Away" />}
          time="9:43 AM"
          dateTime="2026-05-04T09:43"
          actions={actions}
          menu={menu}
          footer={<ReactionBar reactions={reactions} quick={quick} onReact={react} />}
        >
          I have one. I will bring it with the speakers.
        </Message>
        <Message variant="chat" bubble={bubble} role="user" name="Priya Okafor" time="9:45 AM" dateTime="2026-05-04T09:45" actions={actions} menu={menu}>
          Perfect, thank you both.
        </Message>
        <Message
          variant="chat" bubble={bubble}
          role="user"
          name="Priya Okafor"
          time="9:45 AM"
          dateTime="2026-05-04T09:45"
          continued
          actions={actions}
          menu={menu}
          footer={<span style={{ fontSize: 12, color: "color-mix(in oklab, var(--muted-foreground) 80%, var(--foreground))" }}>Edited</span>}
          statusMark={<span style={{ fontSize: 12, color: "color-mix(in oklab, var(--muted-foreground) 80%, var(--foreground))" }}>Seen</span>}
        >
          I will print the seating plan tonight.
        </Message>
      </MessageList>
      <p role="status" style={{ margin: 0, fontSize: 12, color: "var(--muted-foreground)" }}>
        {replying}
      </p>
    </Surface>
  );
}

/**
 * People writing to each other (`variant="chat"`): others at the start on the muted surface under
 * their name and time, with their presence on the avatar, the user's own at the end filled with the
 * primary color, runs from one author grouped with `continued`. Hover a message, or Tab to it, for
 * its action bar.
 */
export const Chat: Story = {
  render: () => <ChatConversation />,
};

/** The pointer has left a message: its action bar fades out where it was, and goes once it has. */
export const ChatLeaving: Story = {
  render: () => (
    <Surface>
      <MessageList label="Chat with Mara Quill" timeDividers={false} style={{ height: 160 }}>
        <Message variant="chat" role="assistant" name="Mara Quill" time="9:41 AM" dateTime="2026-05-04T09:41" actions={actionsFor(() => {}, () => {})}>
          Morning! The venue confirmed the long table for Friday.
        </Message>
      </MessageList>
    </Surface>
  ),
  play: async ({ canvasElement }) => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    let message = canvasElement.querySelector<HTMLElement>("[data-ouro-message-content]");
    while (message === null) {
      await frame();
      message = canvasElement.querySelector<HTMLElement>("[data-ouro-message-content]");
    }
    const row = message.closest<HTMLElement>('[data-ouro="message"]') ?? message;
    while (row.querySelector('[data-ouro-part="bar"]') === null) {
      // Where a pointer over the message would be, so the list does not take it for one resting still.
      const box = message.getBoundingClientRect();
      message.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse", clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 }));
      await frame();
    }
    // pointerleave does not bubble, so it goes to each element the list may listen on.
    for (let up: HTMLElement | null = row; up !== null && up !== canvasElement.parentElement; up = up.parentElement) up.dispatchEvent(new PointerEvent("pointerleave", { pointerType: "mouse" }));
    while (row.querySelector('[data-ouro-part="bar"]') !== null) await frame();
  },
};

/**
 * The chat's times shown by a drag that is held, as an app set to reduce motion shows them: nothing
 * slides, and each message's time fades in beside its bubble, until the drag lets go.
 */
export const ChatTimes: Story = {
  render: () => (
    <OuroProvider motion="reduced">
      <ChatConversation />
    </OuroProvider>
  ),
  play: async ({ canvasElement }) => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const shown = () => canvasElement.ownerDocument.querySelector('[data-ouro-part="times"][data-open]') !== null;
    let scroller = canvasElement.querySelector<HTMLElement>('[data-ouro-part="scroller"]');
    while (scroller === null || scroller.querySelector("[data-ouro-message-content]") === null) {
      await frame();
      scroller = canvasElement.querySelector<HTMLElement>('[data-ouro-part="scroller"]');
    }
    const box = scroller.getBoundingClientRect();
    // A pointer of its own: the real mouse (pointer 1) stays free, uncaptured, for the tests that hover and press after.
    const pointer = { bubbles: true, pointerId: 77, pointerType: "mouse", isPrimary: true, button: 0, buttons: 1, clientY: box.top + 4 };
    const x = box.left + box.width / 2;
    // Toward the list's start: left, or right in a right-to-left page.
    const toward = getComputedStyle(scroller).direction === "rtl" ? 1 : -1;
    // The slide's code may still be loading: press and drag again each frame until the times show, and keep the last drag held.
    for (let tries = 0; !shown() && tries < 300; tries++) {
      scroller.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, clientX: x }));
      for (const step of [6, 12]) scroller.dispatchEvent(new PointerEvent("pointermove", { ...pointer, clientX: x + toward * step }));
      await frame();
      if (!shown()) scroller.dispatchEvent(new PointerEvent("pointerup", { ...pointer, buttons: 0, clientX: x + toward * 12 }));
    }
  },
};

/**
 * The same chat with `bubble="raised"`, a workplace chat's look: others' messages on a raised card,
 * the user's own in a tint of the primary color.
 */
export const ChatRaised: Story = {
  render: () => <ChatConversation bubble="raised" />,
};

// Made-up pictures for the channel stories, drawn here: a settings page mockup and a photo of a lake at dusk.
const drawing = (width: number, height: number, body: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`)}`;
const mockup = drawing(
  1600,
  1000,
  '<rect width="1600" height="1000" fill="#f4f4f6"/><rect width="360" height="1000" fill="#e9e9ee"/>' +
    '<rect x="48" y="56" width="180" height="24" rx="6" fill="#6264a7"/>' +
    [140, 200, 260, 320, 380].map((y) => `<rect x="48" y="${y}" width="${y === 260 ? 260 : 200}" height="18" rx="5" fill="${y === 260 ? "#c5c6e6" : "#d3d3db"}"/>`).join("") +
    '<rect x="440" y="64" width="420" height="40" rx="8" fill="#2b2b33"/><rect x="440" y="124" width="620" height="18" rx="5" fill="#b9b9c4"/>' +
    '<rect x="440" y="190" width="300" height="190" rx="14" fill="#fff" stroke="#6264a7" stroke-width="4"/><rect x="770" y="190" width="300" height="190" rx="14" fill="#2b2b33"/><rect x="1100" y="190" width="300" height="190" rx="14" fill="#fff" stroke="#d3d3db" stroke-width="2"/>' +
    [440, 560, 680, 800].map((y) => `<rect x="440" y="${y}" width="960" height="92" rx="12" fill="#fff" stroke="#e1e1e8" stroke-width="2"/><rect x="472" y="${y + 26}" width="260" height="18" rx="5" fill="#3b3b44"/><rect x="472" y="${y + 56}" width="420" height="14" rx="5" fill="#c4c4ce"/>`).join("") +
    '<rect x="440" y="912" width="180" height="48" rx="10" fill="#6264a7"/>',
);
const lake = drawing(
  1200,
  800,
  '<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a3f7a"/><stop offset="0.55" stop-color="#e8907a"/><stop offset="1" stop-color="#f6c89f"/></linearGradient>' +
    '<linearGradient id="w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d98572"/><stop offset="1" stop-color="#2f3466"/></linearGradient></defs>' +
    '<rect width="1200" height="800" fill="url(#s)"/><circle cx="820" cy="430" r="70" fill="#fde3c0"/>' +
    '<path d="M0 470 L180 360 L330 430 L520 310 L700 420 L880 350 L1200 460 L1200 520 L0 520Z" fill="#2c2f5a"/>' +
    '<rect y="520" width="1200" height="280" fill="url(#w)"/><path d="M0 640 L460 600 L520 800 L0 800Z" fill="#1f2246"/>',
);

/** Who replied, for the stories' thread summaries. */
const repliers = [{ name: "Mara Quill" }, { name: "Theo Brandt" }, { name: "Priya Okafor" }];

/** A channel's own surface: posts run edge to edge on it, with no gap of the story's own between them. */
function Channel({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div style={{ background: "var(--background)", color: "var(--foreground)", border: "1px solid var(--border)", borderRadius: "calc(var(--radius) + 4px)", padding: "0 12px", maxWidth: 720 }}>
      <MessageList label={label} timeDividers={false}>{children}</MessageList>
    </div>
  );
}

function ChannelPosts() {
  const [reactions, setReactions] = useState<Reaction[]>([{ key: "like", label: "Like", emoji: "👍", count: 4, mine: true }]);
  const [opened, setOpened] = useState("");
  const react = (key: string) => setReactions((current) => toggle(current, key));
  // A post's Reply is its thread's (on its name line, or the summary), so its bar holds the rest.
  const actions: readonly MessageAction[] = [{ key: "like", label: "Like", icon: "👍", onClick: () => react("like") }];
  return (
    <>
      <Channel label="Design reviews">
        {/* The first post has no action bar, so a screenshot never catches one shown by a pointer left at the top. */}
        <Message
          variant="post"
          role="assistant"
          name="Jonah Vale"
          presence="busy"
          presenceLabel="In a meeting"
          time="7:30 AM"
          dateTime="2026-05-04T07:30"
          subject="Agenda for Friday's design review"
          footer={<ReactionBar reactions={reactions} onReact={react} />}
          thread={
            <ThreadSummary
              count={3}
              repliers={repliers}
              lastReply="7:44 AM"
              lastReplyDateTime="2026-05-04T07:44"
              label="3 replies to Jonah Vale's post Agenda for Friday's design review"
              onOpen={() => setOpened("Opened the thread: Agenda for Friday's design review")}
            />
          }
        >
          We will look at the new onboarding flow first, then the settings page. Add your questions to this thread before Thursday so we can group them.
        </Message>
        <Message
          variant="post"
          role="assistant"
          name="Build bot"
          nameTag="App"
          avatar={<Avatar name="Build bot" alt="" size="sm" shape="square" />}
          time="7:52 AM"
          dateTime="2026-05-04T07:52"
          actions={actions}
          menu={menu}
          thread={<ThreadSummary count={0} label="Reply to Build bot's post" onOpen={() => setOpened("Started a thread under Build bot's post")} />}
        >
          Build 1432 of the settings page passed. Every check is green.
        </Message>
        <Message
          variant="post"
          role="assistant"
          name="Mara Quill"
          presence="available"
          presenceLabel="Available"
          time="8:05 AM"
          dateTime="2026-05-04T08:05"
          subject="Settings mockups"
          actions={actions}
          menu={menu}
          attachments={
            <Lightbox
              label="Settings mockups, from Mara Quill"
              layout="mosaic"
              framed={false}
              images={[{ src: mockup, alt: "The settings page mockup: Appearance, with light, dark and system themes", width: 1600, height: 1000 }]}
            />
          }
          thread={
            <ThreadSummary
              count={2}
              repliers={repliers.slice(1)}
              lastReply="8:15 AM"
              lastReplyDateTime="2026-05-04T08:15"
              label="2 replies to Mara Quill's post Settings mockups"
              onOpen={() => setOpened("Opened the thread: Settings mockups")}
            />
          }
        >
          New mockups for the settings page are ready. The appearance section now has a system option, which follows the computer's own setting.
        </Message>
        <Message
          variant="post"
          role="user"
          name="Priya Okafor"
          time="8:21 AM"
          dateTime="2026-05-04T08:21"
          actions={actions}
          menu={menu}
          thread={<ThreadSummary count={0} label="Reply to your post" onOpen={() => setOpened("Started a thread under your post")} />}
        >
          The mockups are in the Files tab too.
        </Message>
      </Channel>
      <p role="status" style={{ margin: "8px 0 0", fontSize: 12, color: "var(--muted-foreground)" }}>
        {opened}
      </p>
    </>
  );
}

/**
 * A channel laid out as posts (`variant="post"`), each one starting its own conversation: calm rows rather than boxes, each with the
 * author's picture, name and time, a subject, the text, reactions and the thread's summary under
 * it, and a hairline between posts. A post nobody has answered offers Reply on hover and focus
 * (always on a touch screen), and a picture stays a chat's size until it is opened.
 */
export const Posts: Story = {
  parameters: { screenshot: { name: "message-posts" } },
  render: () => <ChannelPosts />,
};

/** The thread story's actions, which only show where they sit. */
const threadActions = actionsFor(
  () => {},
  () => {},
);

/**
 * A post's thread, as a thread view shows it: the post, how many replies follow, then the
 * replies (`variant="reply"`), unboxed, their text starting where the post's does, with runs from
 * one author grouped (`continued`). Hover a reply, or Tab to it, for its action bar, just past
 * the reply's text.
 */
export const Thread: Story = {
  parameters: { screenshot: { name: "message-thread" } },
  render: () => (
    <Channel label="Thread: Agenda for Friday's design review">
      <Message variant="post" role="assistant" name="Jonah Vale" presence="busy" presenceLabel="In a meeting" time="7:30 AM" subject="Agenda for Friday's design review">
        We will look at the new onboarding flow first, then the settings page. Add your questions to this thread before Thursday so we can group them.
      </Message>
      <div style={{ display: "flex", alignItems: "center", gap: 12, paddingInlineStart: 44, fontSize: 12, color: "color-mix(in oklab, var(--muted-foreground) 80%, var(--foreground))" }}>
        <span>3 replies</span>
        <span style={{ flex: 1, borderTop: "1px solid var(--border)" }} />
      </div>
      <Message variant="reply" role="assistant" name="Mara Quill" presence="available" presenceLabel="Available" time="7:36 AM" actions={threadActions} menu={menu}>
        Can we start with the settings page? Theo is out after lunch.
      </Message>
      <Message variant="reply" role="assistant" name="Mara Quill" time="7:36 AM" continued actions={threadActions} menu={menu}>
        Either way works for me.
      </Message>
      <Message variant="reply" role="user" name="Priya Okafor" time="7:44 AM" actions={threadActions} menu={menu}>
        Swapped. Settings page first.
      </Message>
    </Channel>
  ),
};

function FlatChannelMessages() {
  const [opened, setOpened] = useState("");
  return (
    <>
      <Channel label="Launch crew">
        <Message variant="chat" role="assistant" name="Theo Brandt" presence="away" presenceLabel="Away" time="9:02 AM" dateTime="2026-05-04T09:02">
          Morning! Venue is confirmed for Friday.
        </Message>
        <Message variant="chat" role="assistant" name="Mara Quill" presence="available" presenceLabel="Available" time="9:04 AM" dateTime="2026-05-04T09:04">
          Great news.
        </Message>
        <Message variant="chat" role="assistant" name="Mara Quill" time="9:04 AM" dateTime="2026-05-04T09:04" continued>
          I will bring the long extension cord and the clicker.
        </Message>
        <Message
          variant="chat"
          role="assistant"
          name="Mara Quill"
          time="9:05 AM"
          dateTime="2026-05-04T09:05"
          continued
          attachments={<Lightbox label="Photo from Mara Quill" layout="mosaic" framed={false} images={[{ src: lake, alt: "The lake beside the venue at dusk", width: 1200, height: 800 }]} />}
          thread={
            <ThreadSummary count={2} repliers={repliers.slice(1)} lastReply="9:20 AM" label="2 replies to Mara Quill's photo" onOpen={() => setOpened("Opened the thread under Mara Quill's photo")} />
          }
        />
        {/* An hour and a half later: a quiet time says why the gap is there, so the message under it needs no time of its own. */}
        <p style={{ margin: 0, textAlign: "center", fontSize: 12, color: "color-mix(in oklab, var(--muted-foreground) 80%, var(--foreground))" }}>
          <time dateTime="2026-05-04T10:31">10:31 AM</time>
        </p>
        <Message variant="chat" role="user" name="Priya Okafor">
          Seating plan is printed.
        </Message>
        <Message variant="chat" role="user" name="Priya Okafor" time="10:31 AM" dateTime="2026-05-04T10:31" continued>
          Two copies, one for the door.
        </Message>
      </Channel>
      <p role="status" style={{ margin: "8px 0 0", fontSize: 12, color: "var(--muted-foreground)" }}>
        {opened}
      </p>
    </>
  );
}

/**
 * A channel without threads reads as a chat (`variant="chat"`): runs from one author grouped with
 * `continued`, a quiet time before a run that comes long after the last, the user's own at the end, and a
 * message's thread summary under it when it has replies.
 */
export const FlatChannel: Story = {
  parameters: { screenshot: { name: "message-flat-channel" } },
  render: () => <FlatChannelMessages />,
};

function Replies() {
  const [shown, setShown] = useState("");
  const show = (who: string) => () => setShown(`Showing ${who}'s message`);
  return (
    <Surface>
      <Message variant="chat" role="assistant" name="Mara Quill" time="9:41 AM" dateTime="2026-05-04T09:41">
        Morning! The venue confirmed the long table for Friday. Can someone bring the extension cord for the projector?
      </Message>
      <Message
        variant="chat"
        role="assistant"
        name="Theo Brandt"
        time="9:43 AM"
        dateTime="2026-05-04T09:43"
        quote={{
          author: "Mara Quill",
          excerpt: "Morning! The venue confirmed the long table for Friday. Can someone bring the extension cord for the projector?",
          avatar: <Avatar name="Mara Quill" alt="" size="xs" />,
          at: "2026-05-04T09:41:00Z",
          atText: "Today",
          onActivate: show("Mara Quill"),
        }}
      >
        I have one. I will bring it with the speakers.
      </Message>
      <Message variant="chat" role="user" name="Priya Okafor" time="9:45 AM" dateTime="2026-05-04T09:45" quote={{ author: "Theo Brandt", excerpt: "I have one. I will bring it with the speakers.", onActivate: show("Theo Brandt") }}>
        Perfect, thank you.
      </Message>
      <Message role="user" name="Priya Okafor" quote={{ author: "Ouro", excerpt: "About an hour, covered, somewhere warm." }}>
        And if the kitchen is cold?
      </Message>
      <p role="status" style={{ margin: 0, fontSize: 12, color: "var(--muted-foreground)" }}>
        {shown}
      </p>
    </Surface>
  );
}

function NotSentConversation() {
  const [state, setState] = useState<"failed" | "sent" | "deleted">("failed");
  return (
    <Surface>
      <MessageList label="Chat with Mara Quill" timeDividers={false} style={{ height: 260 }}>
        <Message variant="chat" role="assistant" name="Mara Quill" time="9:41 AM" dateTime="2026-05-04T09:41">
          Are you joining the design review?
        </Message>
        <Message variant="chat" role="user" name="Priya Okafor" time="9:43 AM" dateTime="2026-05-04T09:43">
          Yes, I will be there.
        </Message>
        {state !== "deleted" &&
          (state === "failed" ? (
            <Message variant="chat" role="user" name="Priya Okafor" time="9:44 AM" dateTime="2026-05-04T09:44" continued failed={{ onRetry: () => setState("sent"), onDelete: () => setState("deleted") }}>
              I will bring the printed mockups.
            </Message>
          ) : (
            <Message variant="chat" role="user" name="Priya Okafor" time="9:44 AM" dateTime="2026-05-04T09:44" continued>
              I will bring the printed mockups.
            </Message>
          ))}
      </MessageList>
    </Surface>
  );
}

/**
 * Replies that quote the message they answer (`quote`): a thin rule, the author, the day it was sent (`at`, or the app's
 * own words in `atText`) and a line of what they wrote, at the top of the bubble, with no box. With `onActivate` the quote is a button that shows the
 * quoted message; without it, a plain quote.
 */
export const Quote: Story = {
  parameters: { screenshot: { name: "message-quote" } },
  render: () => <Replies />,
};

/**
 * A chat's reply in a thread, with the line that says where it stands (`context`) above the message it replied to.
 */
export const ReplyInThread: Story = {
  render: () => (
    <Surface>
      <Message variant="chat" role="user" name="Priya Okafor" time="9:45 AM" context="Replied in thread" quote={{ author: "Theo Brandt", excerpt: "I have one. I will bring it with the speakers." }}>
        Perfect, thank you.
      </Message>
    </Surface>
  ),
};

/**
 * A quote's own `context` line above it, with the thread's title as a link, in a bubble that is a button and in one that is not.
 */
export const QuoteContext: Story = {
  parameters: { screenshot: { name: "message-quote-context" } },
  render: () => (
    <Surface>
      <Message
        variant="chat"
        role="assistant"
        name="Theo Brandt"
        time="9:43 AM"
        dateTime="2026-05-04T09:43"
        quote={{
          author: "Mara Quill",
          excerpt: "Morning! The venue confirmed the long table for Friday.",
          at: "2026-05-03T09:41:00Z",
          context: (
            <>
              Replied in thread: <Button size="inline" variant="plain">Friday plans</Button>
            </>
          ),
        }}
      >
        I have one. I will bring it with the speakers.
      </Message>
      <Message variant="chat" role="user" name="Priya Okafor" time="9:45 AM" dateTime="2026-05-04T09:45" quote={{ author: "Theo Brandt", excerpt: "I have one. I will bring it with the speakers.", at: "2026-05-04T09:43:00Z", atText: "9:43 AM", onActivate: () => {} }}>
        Perfect, thank you.
      </Message>
    </Surface>
  ),
};

export const WithLinkedQuote: Story = {
  render: () => (
    <Surface>
      <Message id="lantern-thread" variant="post" role="assistant" name="Fern Moss" subject="Lantern delivery" time="9:20 AM">
        Confirm the delivery window here.
      </Message>
      <Message id="lantern-note" tabIndex={-1} variant="chat" role="assistant" name="Fern Moss" time="9:30 AM" dateTime="2026-11-27T09:30:00Z">
        The lanterns arrive at noon.
      </Message>
      <Message
        variant="chat"
        role="user"
        name="Robin Vale"
        time="9:35 AM"
        quote={{
          author: "Fern Moss",
          excerpt: "The lanterns arrive at noon.",
          at: "2026-11-27T09:30:00Z",
          atText: "Today",
          href: "#lantern-note",
          onOpen: () => {
            const target = document.getElementById("lantern-note");
            target?.scrollIntoView({ behavior: "instant", block: "nearest" });
            target?.focus({ preventScroll: true });
          },
          context: <>Replied in thread: <Link href="#lantern-thread" inline tone="secondary">Lantern delivery</Link></>,
        }}
      >
        I will clear a shelf.
      </Message>
    </Surface>
  ),
};

/**
 * A reply's action bar, shown by keyboard focus: just past the reply's text and level with its
 * top, clear of the name and time above it, however wide the thread.
 */
export const ReplyActions: Story = {
  parameters: { screenshot: { name: "message-reply-actions", focus: true } },
  render: () => (
    <Surface>
      <Message variant="reply" role="assistant" name="Theo Brandt" presence="available" presenceLabel="Available" time="7:44 AM" actions={threadActions} menu={menu}>
        On it.
      </Message>
      <Message variant="reply" role="user" name="Priya Okafor" time="7:46 AM" actions={threadActions} menu={menu}>
        Thanks! I will send the notes after the review.
      </Message>
    </Surface>
  ),
};

/**
 * The user's own message that did not send (`failed`): "Not sent" under it, with Retry and
 * Delete, until the app sends it again or deletes it. Retry here sends it; Delete removes it.
 */
export const NotSent: Story = {
  parameters: { screenshot: { name: "message-not-sent" } },
  render: () => <NotSentConversation />,
};

/**
 * The user's own message the app has sent and not yet heard back about (`pending`). After a
 * second a small clock fades in beside it; a send confirmed sooner never shows one.
 */
export const Pending: Story = {
  render: () => (
    <Surface>
      <Message variant="chat" role="assistant" name="Mara Quill" time="9:41 AM" dateTime="2026-05-04T09:41">
        Are you joining the design review?
      </Message>
      <Message variant="chat" role="user" name="Priya Okafor" time="9:43 AM" dateTime="2026-05-04T09:43" pending>
        Yes, I will be there.
      </Message>
    </Surface>
  ),
};

// Made-up image emoji, drawn here, for names and messages that hold emoji.
const svg = (body: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${body}</svg>`)}`;
const emoji: EmojiCatalogue = {
  categories: [
    {
      id: "symbols",
      label: "Symbols",
      items: [
        { id: "sparkles", name: "Sparkles", text: "✨", src: svg('<path d="m14 3 2.5 8.5L25 14l-8.5 2.5L14 25l-2.5-8.5L3 14l8.5-2.5z" fill="#ffb400"/><path d="m25 19 1.2 3.8L30 24l-3.8 1.2L25 29l-1.2-3.8L20 24l3.8-1.2z" fill="#7c5cff"/>') },
        { id: "party", name: "Party popper", text: "🎉", src: svg('<path d="M5 28 12 9l11 11z" fill="#ffb400"/><circle cx="22" cy="6" r="2" fill="#e8435a"/><circle cx="27" cy="12" r="2" fill="#2bb673"/>') },
      ],
    },
  ],
};

/**
 * `nameContent` shows the author's name with its emoji as an app's own pictures (here through
 * `EmojiText`), while `name` stays what screen readers hear and the initials come from.
 */
export const EmojiInNames: Story = {
  render: () => (
    <Surface>
      <Message variant="chat" role="assistant" name="Riley Example ✨" nameContent={<EmojiText text="Riley Example ✨" catalogue={emoji} />} avatar={<Avatar name="Riley Example" alt="" size="sm" />} time="9:41 AM">
        <EmojiText text="Demo went well 🎉" catalogue={emoji} />
      </Message>
      <Message variant="post" role="assistant" name="Release bot ✨" nameContent={<EmojiText text="Release bot ✨" catalogue={emoji} />} avatar={<Avatar name="Release bot" alt="" size="sm" />} time="9:45 AM" subject="v1.3.0 is out">
        <EmojiText text="Notes are on the site 🎉" catalogue={emoji} />
      </Message>
    </Surface>
  ),
};

/**
 * A chat with an AI agent: its tile avatar with a presence dot and a quiet
 * "AI agent" tag after its name, which screen readers hear after the name.
 */
export const Agent: Story = {
  parameters: { screenshot: { name: "message-agent" } },
  render: () => (
    <Surface>
      <Message
        variant="chat"
        role="assistant"
        name="Halden"
        nameTag="AI agent"
        avatar={<Avatar name="Halden" alt="" size="sm" shape="agent" />}
        time="3:24 PM"
        dateTime="2026-05-04T15:24"
      >
        Hi, I'm Halden. Ask me about the launch plan.
      </Message>
      <Message variant="chat" role="user" name="Priya Okafor" time="3:29 PM" dateTime="2026-05-04T15:29">
        Can you summarize the launch notes for the team?
      </Message>
      <Message
        variant="chat"
        role="assistant"
        name="Halden"
        nameTag="AI agent"
        avatar={<Avatar name="Halden" alt="" size="sm" shape="agent" />}
        time="3:31 PM"
        dateTime="2026-05-04T15:31"
      >
        I'll post the summary of the launch notes by 4:00.
      </Message>
      <Message variant="chat" role="assistant" name="Mara Quill" presence="available" presenceLabel="Available" time="3:33 PM" dateTime="2026-05-04T15:33">
        Thanks, Halden. I'll add the photos.
      </Message>
    </Surface>
  ),
};

/** In a narrow column, a wide tag wraps under the name with the time instead of cutting the name short. */
export const WideNameTag: Story = {
  render: () => (
    <Surface>
      <div style={{ width: 220 }}>
        <Message variant="post" role="assistant" name="Alex Example" nameTag="External · Fabrikam · not trusted" time="3:24 PM">
          Launch crew sync
        </Message>
      </div>
    </Surface>
  ),
};

/** While the author's name is still loading (`name={null}`), a name-sized line holds its place and the avatar shimmers; nothing moves when the name arrives. */
export const NameLoading: Story = {
  parameters: { screenshot: { name: "message-name-loading" } },
  render: () => (
    <Surface>
      <Message variant="post" role="assistant" name={null} time="9:41">
        The dough is ready when it springs back slowly.
      </Message>
      <Message variant="chat" role="assistant" name={null} time="9:42">
        Cover it and leave it somewhere warm.
      </Message>
    </Surface>
  ),
};

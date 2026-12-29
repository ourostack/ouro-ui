# RingCard

Generated from the source beside it and installed with it, so the two match.

An incoming call, with the caller and the person's choice of audio, video or decline.

```tsx
import { RingCard } from "@/components/ouro/ring-card/ring-card";

<RingCard arriving caller="Mara Vale" kind="video" announcement="Mara Vale is calling."
  onDecline={decline} onAudio={answerAudio} onVideo={answerVideo} />
```

- Use `Alert` instead when showing an app notice, and `ConfirmDialog` when a decision must interrupt.

Props (* is required):
- announcement*: string. The ring's assertive announcement, including any page-owned shortcuts. Clear after the person acts.
- arriving: boolean. Animate a newly received call. Omit for a call already present when the page loads.
- avatar: { src?: string | undefined }. The caller's photo; their initials stand in while it loads.
- caller*: string. Who is calling.
- chips: ReactNode. Quiet alternatives, such as a Button to message instead. Hidden during pending and failure.
- className: string. Layout only: width, margins and placement. Appearance belongs to RingCard.
- failure: { title: string; line?: string | null | undefined; action: ReactNode; announcement: string } | null. Failure content, a host-provided recovery control and a polite announcement.
- keys: { decline: string; audio: string; video: string }. Optional page-owned shortcuts, shown in tooltips. RingCard registers no keyboard handlers.
- kind*: "audio" | "video". How the incoming call arrives.
- labels: { region: (caller: string) => string; audioCall: string; videoCall: string; decline: string; audio: string; video: string; answerAudio: string; answerVideo: string }. Translate the card's words with the rest of the app.
- note: string | null. The caller's optional note.
- onAudio*: MouseEventHandler<HTMLButtonElement>. The person's audio answer; never offer it through an agent door.
- onDecline*: MouseEventHandler<HTMLButtonElement>. The person's decline action; never offer it through an agent door.
- onVideo*: MouseEventHandler<HTMLButtonElement>. The person's video answer; never offer it through an agent door.
- pending: { label: string; media: "audio" | "video" | null } | null. A calm line instead of the choices while the call connects or declines.
- ref: Ref<HTMLDivElement>. Reaches the rendered element.

It also takes the element's own attributes and handlers, such as `id`, `aria-*` and `onClick`.

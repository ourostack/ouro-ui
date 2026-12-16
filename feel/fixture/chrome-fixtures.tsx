import "../../app.css";
import { createElement, type CSSProperties, type ReactNode } from "react";

const surface: CSSProperties = {
  background: "var(--card)",
  border: "1px solid var(--border)",
  borderRadius: "var(--radius-ouro-sm)",
};

const pane = (style: CSSProperties = {}) => (
  <div style={{ ...surface, width: 120, height: 96, ...style }} />
);

const fixtures: Record<string, ReactNode> = {
  "pane-edge-high": <div style={{ display: "flex", gap: 8 }}>{pane()}{pane({ height: 104 })}</div>,
  "pane-corner-square": <div style={{ display: "flex", gap: 8 }}>{pane({ borderTopRightRadius: 0, borderBottomRightRadius: 0 })}{pane()}</div>,
  "pane-allowed": (
    <div style={{ display: "flex", gap: 8 }}>
      <div data-ouro-allow="near-miss" data-ouro-allow-why="two slices of one avatar" style={{ display: "flex", gap: 8 }}>{pane({ borderTopRightRadius: 0, borderBottomRightRadius: 0 })}{pane()}</div>
    </div>
  ),
  "pane-unexplained-allow": <div style={{ display: "flex", gap: 8 }}><div data-ouro-allow="near-miss" style={{ display: "flex", gap: 8 }}>{pane({ borderTopRightRadius: 0, borderBottomRightRadius: 0 })}{pane()}</div></div>,
  "pane-grid-corner": (
    <div style={{ display: "grid", gridTemplateColumns: "56px 120px", gridTemplateRows: "32px 200px", gap: 0 }}>
      <div style={{ ...surface, borderTopRightRadius: 0, borderBottomRightRadius: 0 }} />
      <div style={{ ...surface }} />
    </div>
  ),
  "pane-table-cells": (
    <table style={{ borderCollapse: "separate", borderSpacing: 0 }}><tbody><tr>
      <td style={{ ...surface, borderTopRightRadius: 0, width: 80, height: 40 }}>a</td><td style={{ ...surface, width: 80, height: 40 }}>b</td>
    </tr></tbody></table>
  ),
  "pane-clean": <div style={{ display: "flex", gap: 8 }}>{pane()}{pane()}</div>,
  "nested-card": <div style={{ ...surface, display: "inline-flex", padding: "calc(var(--ouro-size-2) - 1px)" }}><div style={{ ...surface, width: 120, height: 72 }} /></div>,
  "nested-filled": (
    <div style={{ background: "var(--card)", borderRadius: "var(--radius-ouro-sm)", display: "inline-flex", padding: "var(--ouro-size-2)" }}>
      <div style={{ background: "var(--muted)", borderRadius: "var(--radius-ouro-sm)", width: 120, height: 72 }} />
    </div>
  ),
  "nested-divider": <div><p>Content</p><hr /></div>,
  "nested-band": <div><p>Content</p><div style={{ height: 24, background: "var(--muted)" }} /></div>,
  "nested-clean": pane(),
  "label-next-to-icon": (
    <div style={{ position: "relative", width: 420, height: 80 }}>
      <button aria-label="Toolbar action" style={{ position: "absolute", left: 8, top: 8, width: 36, height: 36 }}>
        <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="8" r="6" /></svg>
      </button>
      <label htmlFor="far-control" style={{ position: "absolute", left: 8, top: 52 }}>Workspace</label>
      <input id="far-control" style={{ position: "absolute", right: 8, top: 48 }} />
    </div>
  ),
  "label-selected-icon-pair": (
    <div style={{ position: "relative", width: 420, height: 80 }}>
      <button role="tab" aria-selected="true" aria-labelledby="selected-item" style={{ position: "absolute", left: 8, top: 8, height: 36, display: "flex", alignItems: "center", gap: 4 }}>
        <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="8" r="6" /></svg>
        <span id="selected-item">Overview</span>
      </button>
      <input aria-labelledby="selected-item" style={{ position: "absolute", right: 8, top: 48 }} />
    </div>
  ),
  "elevation-sibling-flat": (
    <div style={{ display: "flex", gap: 16 }}>
      <div style={{ ...surface, width: 120, height: 72, boxShadow: "var(--shadow-sm)" }} />
      <div style={{ ...surface, width: 120, height: 72 }} />
    </div>
  ),
  "elevation-nested": (
    <div style={{ ...surface, width: 180, height: 120, boxShadow: "var(--shadow-sm)", padding: "var(--ouro-size-2)" }}>
      <div style={{ ...surface, width: 120, height: 72, boxShadow: "var(--shadow-xs)" }} />
    </div>
  ),
  "elevation-clean": (
    <div style={{ display: "flex", gap: 16 }}>
      <div style={{ ...surface, width: 120, height: 72, boxShadow: "var(--shadow-sm)" }} />
      <div style={{ ...surface, width: 120, height: 72, boxShadow: "var(--shadow-sm)" }} />
    </div>
  ),
  "text-high": <button style={{ height: 48, display: "flex", alignItems: "flex-start", padding: 2 }}>Continue</button>,
  "text-low": <button style={{ height: 48, display: "flex", alignItems: "flex-end", padding: 2 }}>Continue</button>,
  "text-clean": (
    <button style={{ height: 48, display: "flex", alignItems: "center", padding: "0 8px" }}>
      <span style={{ textBox: "trim-both cap alphabetic" } as CSSProperties}>Continue</span>
    </button>
  ),
  "label-outside-active-item": (
    <div style={{ position: "relative", width: 300, height: 80 }}>
      <button role="tab" aria-selected="true" aria-labelledby="place-name" style={{ position: "absolute", left: 8, top: 8, width: 36, height: 36 }}>
        <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="8" r="6" /></svg>
      </button>
      <span id="place-name" style={{ position: "absolute", left: 56, top: 16 }}>Overview</span>
    </div>
  ),
  "label-inside-active-item": (
    <div style={{ position: "relative", width: 300, height: 80 }}>
      <button role="tab" aria-selected="true" aria-labelledby="place-name" style={{ position: "absolute", left: 8, top: 8, height: 36, padding: "0 8px", display: "flex", alignItems: "center", gap: 4 }}>
        <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="8" r="6" /></svg>
        <span id="place-name">Overview</span>
      </button>
    </div>
  ),
  "agent-heavy-backing": (
    <div style={{ display: "flex", gap: 8 }}>
      <span data-ouro="avatar" data-shape="agent" style={{ width: 32, height: 32, display: "inline-grid", placeItems: "center" }}>
        <span style={{ width: 28, height: 28, borderRadius: 8, background: "var(--muted)", display: "grid", placeItems: "center" }}><svg viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="8" r="6" /></svg></span>
      </span>
      <span data-ouro="avatar" data-shape="agent" style={{ width: 32, height: 32, display: "inline-grid", placeItems: "center" }}>
        <svg viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="8" r="6" /></svg>
      </span>
    </div>
  ),
  "agent-with-presence": <span data-ouro="avatar" data-shape="agent" data-presence="busy"><span data-ouro-presence-shape /></span>,
  "agent-clean": <span data-ouro="avatar" data-shape="agent"><span data-ouro-avatar-surface /></span>,
  "label-same-component-other-icon": (
    <div data-ouro="toolbar" style={{ position: "relative", width: 420, height: 80 }}>
      <button data-ouro-control="toolbar" aria-label="Toolbar action" style={{ position: "absolute", left: 8, top: 8, width: 36, height: 36 }}>
        <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="8" r="6" /></svg>
      </button>
      <label htmlFor="far-toolbar-control" style={{ position: "absolute", left: 8, top: 52 }}>Workspace</label>
      <input id="far-toolbar-control" data-ouro-control="toolbar" style={{ position: "absolute", right: 8, top: 48 }} />
    </div>
  ),
  "shelf-opaque-cliff": (
    <div style={{ display: "flex", flexDirection: "column", width: 360, height: 320, background: "var(--background)" }}>
      <div style={{ height: 48, flexShrink: 0, display: "flex", alignItems: "center", padding: "0 12px", background: "var(--background)" }}>
        <span>Design review</span>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", background: "var(--background)" }}>
        <div style={{ height: 600, padding: "0 12px" }}>Scrolled thread body</div>
      </div>
    </div>
  ),
  "shelf-pushed-floating-pills": (
    <div style={{ display: "flex", flexDirection: "column", width: 360, height: 320, background: "var(--background)" }}>
      <div style={{ height: 48, flexShrink: 0, display: "flex", alignItems: "center", padding: "0 12px", background: "var(--background)", borderBottom: "1px solid var(--border)" }}>
        <span>Sidebar bar</span>
      </div>
      <div style={{ position: "relative", flex: 1, minHeight: 0 }}>
        <header style={{ position: "absolute", insetInline: 0, top: 0, display: "flex", justifyContent: "space-between", padding: 12, zIndex: 2 }}>
          <div style={{ height: 44, display: "flex", alignItems: "center", padding: "0 16px", borderRadius: 9999, backdropFilter: "blur(24px)", WebkitBackdropFilter: "blur(24px)", background: "color-mix(in oklab, var(--background) 72%, transparent)" }}>
            Design review
          </div>
        </header>
        <div style={{ height: "100%", overflowY: "auto", background: "var(--background)" }}>
          <div style={{ height: 600, padding: "72px 12px 12px" }}>Scrolled thread body</div>
        </div>
      </div>
    </div>
  ),
  "shelf-unexplained-allow": (
    <div style={{ display: "flex", flexDirection: "column", width: 360, height: 320, background: "var(--background)" }}>
      <div data-ouro-allow="opaque-scroll-shelf" style={{ height: 48, flexShrink: 0, display: "flex", alignItems: "center", padding: "0 12px", background: "var(--background)" }}>
        <span>Design review</span>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", background: "var(--background)" }}>
        <div style={{ height: 600, padding: "0 12px" }}>Scrolled thread body</div>
      </div>
    </div>
  ),
  "shelf-bordered-toolbar": (
    <div style={{ display: "flex", flexDirection: "column", width: 360, height: 320, background: "var(--background)" }}>
      <div style={{ height: 48, flexShrink: 0, display: "flex", alignItems: "center", padding: "0 12px", background: "var(--background)", borderBottom: "1px solid var(--border)" }}>
        <span>Toolbar</span>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", background: "var(--background)" }}>
        <div style={{ height: 600, padding: "0 12px" }}>Scrolled thread body</div>
      </div>
    </div>
  ),
  "shelf-shadowed-bar": (
    <div style={{ display: "flex", flexDirection: "column", width: 360, height: 320, background: "var(--background)" }}>
      <div style={{ height: 48, flexShrink: 0, display: "flex", alignItems: "center", padding: "0 12px", background: "var(--background)", boxShadow: "var(--shadow-sm)" }}>
        <span>Formatting</span>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", background: "var(--background)" }}>
        <div style={{ height: 600, padding: "0 12px" }}>Scrolled thread body</div>
      </div>
    </div>
  ),
  "shelf-glass-blur": (
    <div style={{ display: "flex", flexDirection: "column", width: 360, height: 320, background: "var(--background)" }}>
      <div style={{ height: 52, flexShrink: 0, display: "flex", alignItems: "center", padding: "0 16px", background: "color-mix(in oklab, var(--background) 80%, transparent)", backdropFilter: "blur(24px)", WebkitBackdropFilter: "blur(24px)", borderBottom: "1px solid var(--border)" }}>
        <span>Calendar</span>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", background: "var(--background)" }}>
        <div style={{ height: 600, padding: "0 16px" }}>Scrolled thread body</div>
      </div>
    </div>
  ),
  "shelf-mask-fade": (
    <div style={{ display: "flex", flexDirection: "column", width: 360, height: 320, background: "var(--background)" }}>
      <div style={{ height: 48, flexShrink: 0, display: "flex", alignItems: "center", padding: "0 12px", background: "var(--background)" }}>
        <span>Design review</span>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", background: "var(--background)", maskImage: "linear-gradient(to bottom, transparent, black 24px)", WebkitMaskImage: "linear-gradient(to bottom, transparent, black 24px)" }}>
        <div style={{ height: 600, padding: "24px 12px 12px" }}>Scrolled thread body</div>
      </div>
    </div>
  ),
  "shelf-floating-over-scrollport": (
    <div style={{ position: "relative", width: 360, height: 320, background: "var(--background)" }}>
      <header style={{ position: "absolute", insetInline: 0, top: 0, display: "flex", justifyContent: "space-between", padding: 12, zIndex: 2 }}>
        <div style={{ height: 44, display: "flex", alignItems: "center", padding: "0 16px", borderRadius: 9999, backdropFilter: "blur(24px)", WebkitBackdropFilter: "blur(24px)", background: "color-mix(in oklab, var(--background) 72%, transparent)" }}>
          Design review
        </div>
      </header>
      <div style={{ height: "100%", overflowY: "auto", background: "var(--background)" }}>
        <div style={{ height: 600, padding: "72px 12px 12px" }}>Scrolled thread body</div>
      </div>
    </div>
  ),
  "shelf-bottom-cliff": (
    <div style={{ display: "flex", flexDirection: "column", width: 360, height: 320, background: "var(--background)" }}>
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", background: "var(--background)" }}>
        <div style={{ height: 600, padding: "0 12px" }}>Scrolled thread body</div>
      </div>
      <div style={{ height: 56, flexShrink: 0, display: "flex", alignItems: "center", padding: "0 12px", background: "var(--background)" }}>
        <span>Reply to the thread</span>
      </div>
    </div>
  ),
  "shelf-bottom-bordered": (
    <div style={{ display: "flex", flexDirection: "column", width: 360, height: 320, background: "var(--background)" }}>
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", background: "var(--background)" }}>
        <div style={{ height: 600, padding: "0 12px" }}>Scrolled thread body</div>
      </div>
      <div style={{ height: 56, flexShrink: 0, display: "flex", alignItems: "center", padding: "0 12px", background: "var(--background)", borderTop: "1px solid var(--border)" }}>
        <span>Reply to the thread</span>
      </div>
    </div>
  ),
  "veil-composer-backing": (
    <div style={{ position: "relative", width: 360, height: 320, background: "var(--background)" }}>
      <div style={{ height: "100%", overflowY: "auto", background: "var(--background)" }}>
        <div style={{ height: 600, padding: "12px 12px 96px" }}>Scrolled thread body</div>
      </div>
      <div style={{ position: "absolute", insetInline: 0, bottom: 0, padding: 12, background: "var(--background)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: 8, borderRadius: 16, border: "1px solid var(--border)", background: "var(--background)", boxShadow: "var(--shadow-lg)" }}>
          <textarea aria-label="Message" rows={1} style={{ flex: 1, resize: "none", border: 0, background: "transparent" }} />
        </div>
      </div>
    </div>
  ),
  "veil-sticky-strip": (
    <div style={{ width: 360, height: 320, overflowY: "auto", background: "var(--background)" }}>
      <div style={{ position: "sticky", top: 0, height: 40, display: "flex", alignItems: "center", padding: "0 12px", background: "var(--background)" }}>Looking at the design review</div>
      <div style={{ height: 600, padding: "0 12px" }}>Scrolled thread body</div>
    </div>
  ),
  "veil-fade-bottom": (
    <div style={{ position: "relative", width: 360, height: 320, background: "var(--background)" }}>
      <div style={{ height: "100%", overflowY: "auto", background: "var(--background)" }}>
        <div style={{ height: 600, padding: "12px 12px 96px" }}>Scrolled thread body</div>
      </div>
      <div style={{ position: "absolute", insetInline: 0, bottom: 0, height: 64, pointerEvents: "none", background: "linear-gradient(to top, var(--background), transparent)" }} />
    </div>
  ),
  "veil-fade-top": (
    <div style={{ position: "relative", width: 360, height: 320, background: "var(--background)" }}>
      <div style={{ height: "100%", overflowY: "auto", background: "var(--background)" }}>
        <div style={{ height: 600, padding: "12px 12px 96px" }}>Scrolled thread body</div>
      </div>
      <div style={{ position: "absolute", insetInline: 0, top: 0, height: 48, pointerEvents: "none", background: "linear-gradient(to bottom, var(--background) 40%, transparent)" }} />
    </div>
  ),
  "veil-floating-card": (
    <div style={{ position: "relative", width: 360, height: 320, background: "var(--background)" }}>
      <div style={{ height: "100%", overflowY: "auto", background: "var(--background)" }}>
        <div style={{ height: 600, padding: "12px 12px 96px" }}>Scrolled thread body</div>
      </div>
      <div style={{ position: "absolute", insetInline: 12, bottom: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: 8, borderRadius: 16, border: "1px solid var(--border)", background: "var(--background)", boxShadow: "var(--shadow-lg)" }}>
          <textarea aria-label="Message" rows={1} style={{ flex: 1, resize: "none", border: 0, background: "transparent" }} />
        </div>
      </div>
    </div>
  ),
  "veil-glass-bar": (
    <div style={{ position: "relative", width: 360, height: 320, background: "var(--background)" }}>
      <div style={{ height: "100%", overflowY: "auto", background: "var(--background)" }}>
        <div style={{ height: 600, padding: "12px 12px 96px" }}>Scrolled thread body</div>
      </div>
      <div style={{ position: "absolute", insetInline: 0, bottom: 0, padding: 12, backdropFilter: "blur(24px)", WebkitBackdropFilter: "blur(24px)", background: "color-mix(in oklab, var(--background) 72%, transparent)" }}>
        <span>Looking at the design review</span>
      </div>
    </div>
  ),
  "veil-allowed": (
    <div style={{ position: "relative", width: 360, height: 320, background: "var(--background)" }}>
      <div style={{ height: "100%", overflowY: "auto", background: "var(--background)" }}>
        <div style={{ height: 600, padding: "12px 12px 96px" }}>Scrolled thread body</div>
      </div>
      <div data-ouro-allow="opaque-scroll-shelf" data-ouro-allow-why="a full-bleed keyboard tray that the content above stops at" style={{ position: "absolute", insetInline: 0, bottom: 0, padding: 12, background: "var(--background)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: 8, borderRadius: 16, border: "1px solid var(--border)", background: "var(--background)", boxShadow: "var(--shadow-lg)" }}>
          <textarea aria-label="Message" rows={1} style={{ flex: 1, resize: "none", border: 0, background: "transparent" }} />
        </div>
      </div>
    </div>
  ),
  "shelf-allowed": (
    <div style={{ display: "flex", flexDirection: "column", width: 360, height: 320, background: "var(--background)" }}>
      <div data-ouro-allow="opaque-scroll-shelf" data-ouro-allow-why="intentional flush surface above a custom canvas" style={{ height: 48, flexShrink: 0, display: "flex", alignItems: "center", padding: "0 12px", background: "var(--background)" }}>
        <span>Design review</span>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", background: "var(--background)" }}>
        <div style={{ height: 600, padding: "0 12px" }}>Scrolled thread body</div>
      </div>
    </div>
  ),
  "ghost-gutter-avatarless": (
    <div data-ouro="message-list" style={{ width: 480, height: 240, position: "relative" }}>
      <div data-ouro-message-list-scroller="" style={{ height: "100%", overflowY: "auto" }}>
        <div data-ouro-message-list-content="" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          <article data-ouro="message" data-role="assistant" data-variant="chat" style={{ display: "flex", gap: 8 }}>
            <span data-ouro-message-gutter="" style={{ display: "flex", width: 32, flexShrink: 0 }} />
            <div data-ouro-message-content="" style={{ padding: "8px 12px", borderRadius: 12, background: "var(--muted)" }}>Hello there</div>
          </article>
          <article data-ouro="message" data-role="user" data-variant="chat" style={{ display: "flex", flexDirection: "row-reverse", gap: 8 }}>
            <div data-ouro-message-content="" style={{ padding: "8px 12px", borderRadius: 12, background: "var(--primary)", color: "var(--primary-foreground)" }}>Hi back</div>
          </article>
        </div>
      </div>
    </div>
  ),
  "ghost-gutter-clean-pair": (
    <div data-ouro="message-list" style={{ width: 480, height: 240, position: "relative" }}>
      <div data-ouro-message-list-scroller="" style={{ height: "100%", overflowY: "auto" }}>
        <div data-ouro-message-list-content="" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          <article data-ouro="message" data-role="assistant" data-variant="chat" style={{ display: "flex", gap: 8 }}>
            <div data-ouro-message-content="" style={{ padding: "8px 12px", borderRadius: 12, background: "var(--muted)" }}>Hello there</div>
          </article>
          <article data-ouro="message" data-role="user" data-variant="chat" style={{ display: "flex", flexDirection: "row-reverse", gap: 8 }}>
            <div data-ouro-message-content="" style={{ padding: "8px 12px", borderRadius: 12, background: "var(--primary)", color: "var(--primary-foreground)" }}>Hi back</div>
          </article>
        </div>
      </div>
    </div>
  ),
  "ghost-gutter-with-avatars": (
    <div data-ouro="message-list" style={{ width: 480, height: 240, position: "relative" }}>
      <div data-ouro-message-list-scroller="" style={{ height: "100%", overflowY: "auto" }}>
        <div data-ouro-message-list-content="" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          <article data-ouro="message" data-role="assistant" data-variant="chat" style={{ display: "flex", gap: 8 }}>
            <span data-ouro-message-gutter="" style={{ display: "flex", width: 32, flexShrink: 0 }}>
              <span data-ouro="avatar" style={{ display: "inline-flex", width: 32, height: 32, borderRadius: 8, background: "var(--muted)" }}>AL</span>
            </span>
            <div data-ouro-message-content="" style={{ padding: "8px 12px", borderRadius: 12, background: "var(--muted)" }}>First message</div>
          </article>
          <article data-ouro="message" data-role="assistant" data-variant="chat" style={{ display: "flex", gap: 8 }}>
            <span data-ouro-message-gutter="" style={{ display: "flex", width: 32, flexShrink: 0 }} />
            <div data-ouro-message-content="" style={{ padding: "8px 12px", borderRadius: 12, background: "var(--muted)" }}>Continued run</div>
          </article>
          <article data-ouro="message" data-role="user" data-variant="chat" style={{ display: "flex", flexDirection: "row-reverse", gap: 8 }}>
            <div data-ouro-message-content="" style={{ padding: "8px 12px", borderRadius: 12, background: "var(--primary)", color: "var(--primary-foreground)" }}>Sounds good</div>
          </article>
        </div>
      </div>
    </div>
  ),
  "ghost-gutter-allowed": (
    <div data-ouro="message-list" data-ouro-allow="ghost-avatar-gutter" data-ouro-allow-why="intentional gutter alignment" style={{ width: 480, height: 240, position: "relative" }}>
      <div data-ouro-message-list-scroller="" style={{ height: "100%", overflowY: "auto" }}>
        <div data-ouro-message-list-content="" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          <article data-ouro="message" data-role="assistant" data-variant="chat" style={{ display: "flex", gap: 8 }}>
            <span data-ouro-message-gutter="" style={{ display: "flex", width: 32, flexShrink: 0 }} />
            <div data-ouro-message-content="" style={{ padding: "8px 12px", borderRadius: 12, background: "var(--muted)" }}>Hello there</div>
          </article>
          <article data-ouro="message" data-role="user" data-variant="chat" style={{ display: "flex", flexDirection: "row-reverse", gap: 8 }}>
            <div data-ouro-message-content="" style={{ padding: "8px 12px", borderRadius: 12, background: "var(--primary)", color: "var(--primary-foreground)" }}>Hi back</div>
          </article>
        </div>
      </div>
    </div>
  ),
  "floating-composer-tangent": (
    <div style={{ position: "relative", width: 520, height: 320, background: "var(--background)" }}>
      <div data-ouro="message-list" style={{ height: "100%", position: "relative" }}>
        <div data-ouro-message-list-scroller="" style={{ height: "100%", overflowY: "auto" }}>
          <div data-ouro-message-list-content="" style={{ padding: "16px 16px 88px", display: "flex", flexDirection: "column", gap: 12 }}>
            <article data-ouro="message" data-role="assistant" data-variant="chat" style={{ display: "flex" }}>
              <div data-ouro-message-content="" style={{ padding: "8px 12px", borderRadius: 12, background: "var(--muted)" }}>Flush edge demo</div>
            </article>
            <article data-ouro="message" data-role="user" data-variant="chat" style={{ display: "flex", flexDirection: "row-reverse" }}>
              <div data-ouro-message-content="" style={{ padding: "8px 12px", borderRadius: 12, background: "var(--primary)", color: "var(--primary-foreground)" }}>Zero-px tangent</div>
            </article>
          </div>
        </div>
      </div>
      <div style={{ position: "absolute", left: 16, right: 16, bottom: 12 }}>
        <div data-ouro-composer-frame="" style={{ height: 44, borderRadius: 16, border: "1px solid var(--border)", background: "var(--background)", boxShadow: "var(--shadow-lg)" }} />
      </div>
    </div>
  ),
  "floating-composer-asymmetric": (
    <div style={{ position: "relative", width: 520, height: 320, background: "var(--background)" }}>
      <div data-ouro="message-list" style={{ height: "100%", position: "relative" }}>
        <div data-ouro-message-list-scroller="" style={{ height: "100%", overflowY: "auto" }}>
          <div data-ouro-message-list-content="" style={{ padding: "16px 16px 88px", display: "flex", flexDirection: "column", gap: 12 }}>
            <article data-ouro="message" data-role="assistant" data-variant="chat" style={{ display: "flex" }}>
              <div data-ouro-message-content="" style={{ padding: "8px 12px", borderRadius: 12, background: "var(--muted)" }}>Left sits far out</div>
            </article>
            <article data-ouro="message" data-role="user" data-variant="chat" style={{ display: "flex", flexDirection: "row-reverse" }}>
              <div data-ouro-message-content="" style={{ padding: "8px 12px", borderRadius: 12, background: "var(--primary)", color: "var(--primary-foreground)" }}>Right sits closer</div>
            </article>
          </div>
        </div>
      </div>
      <div style={{ position: "absolute", left: 48, right: 28, bottom: 12 }}>
        <div data-ouro-composer-frame="" style={{ height: 44, borderRadius: 16, border: "1px solid var(--border)", background: "var(--background)", boxShadow: "var(--shadow-lg)" }} />
      </div>
    </div>
  ),
  "floating-composer-clean": (
    <div style={{ position: "relative", width: 520, height: 320, background: "var(--background)" }}>
      <div data-ouro="message-list" style={{ height: "100%", position: "relative" }}>
        <div data-ouro-message-list-scroller="" style={{ height: "100%", overflowY: "auto" }}>
          <div data-ouro-message-list-content="" style={{ padding: "16px 16px 88px", display: "flex", flexDirection: "column", gap: 12 }}>
            <article data-ouro="message" data-role="assistant" data-variant="chat" style={{ display: "flex" }}>
              <div data-ouro-message-content="" style={{ padding: "8px 12px", borderRadius: 12, background: "var(--muted)" }}>Symmetrically wider stream</div>
            </article>
            <article data-ouro="message" data-role="user" data-variant="chat" style={{ display: "flex", flexDirection: "row-reverse" }}>
              <div data-ouro-message-content="" style={{ padding: "8px 12px", borderRadius: 12, background: "var(--primary)", color: "var(--primary-foreground)" }}>Clear Z-plane separation</div>
            </article>
          </div>
        </div>
      </div>
      <div style={{ position: "absolute", left: 32, right: 32, bottom: 12 }}>
        <div data-ouro-composer-frame="" style={{ height: 44, borderRadius: 16, border: "1px solid var(--border)", background: "var(--background)", boxShadow: "var(--shadow-lg)" }} />
      </div>
    </div>
  ),
  "floating-composer-incoming-only-tangent": (
    <div style={{ position: "relative", width: 520, height: 320, background: "var(--background)" }}>
      <div data-ouro="message-list" style={{ height: "100%", position: "relative" }}>
        <div data-ouro-message-list-scroller="" style={{ height: "100%", overflowY: "auto" }}>
          <div data-ouro-message-list-content="" style={{ padding: "16px 16px 88px", display: "flex", flexDirection: "column", gap: 12 }}>
            <article data-ouro="message" data-role="assistant" data-variant="chat" style={{ display: "flex" }}>
              <div data-ouro-message-content="" style={{ maxWidth: "85%", padding: "8px 12px", borderRadius: 12, background: "var(--muted)" }}>Only incoming bubbles in view</div>
            </article>
          </div>
        </div>
      </div>
      <div style={{ position: "absolute", left: 32, right: 16, bottom: 12 }}>
        <div data-ouro-composer-frame="" style={{ height: 44, borderRadius: 16, border: "1px solid var(--border)", background: "var(--background)", boxShadow: "var(--shadow-lg)" }} />
      </div>
    </div>
  ),
  "floating-composer-incoming-only-clean": (
    <div style={{ position: "relative", width: 520, height: 320, background: "var(--background)" }}>
      <div data-ouro="message-list" style={{ height: "100%", position: "relative" }}>
        <div data-ouro-message-list-scroller="" style={{ height: "100%", overflowY: "auto" }}>
          <div data-ouro-message-list-content="" style={{ padding: "16px 16px 88px", display: "flex", flexDirection: "column", gap: 12 }}>
            <article data-ouro="message" data-role="assistant" data-variant="chat" style={{ display: "flex" }}>
              <div data-ouro-message-content="" style={{ maxWidth: "85%", padding: "8px 12px", borderRadius: 12, background: "var(--muted)" }}>Only incoming bubbles in view</div>
            </article>
          </div>
        </div>
      </div>
      <div style={{ position: "absolute", left: 32, right: 32, bottom: 12 }}>
        <div data-ouro-composer-frame="" style={{ height: 44, borderRadius: 16, border: "1px solid var(--border)", background: "var(--background)", boxShadow: "var(--shadow-lg)" }} />
      </div>
    </div>
  ),
  "floating-composer-allowed": (
    <div style={{ position: "relative", width: 520, height: 320, background: "var(--background)" }}>
      <div data-ouro="message-list" style={{ height: "100%", position: "relative" }}>
        <div data-ouro-message-list-scroller="" style={{ height: "100%", overflowY: "auto" }}>
          <div data-ouro-message-list-content="" style={{ padding: "16px 16px 88px", display: "flex", flexDirection: "column", gap: 12 }}>
            <article data-ouro="message" data-role="assistant" data-variant="chat" style={{ display: "flex" }}>
              <div data-ouro-message-content="" style={{ padding: "8px 12px", borderRadius: 12, background: "var(--muted)" }}>Opted out flush</div>
            </article>
            <article data-ouro="message" data-role="user" data-variant="chat" style={{ display: "flex", flexDirection: "row-reverse" }}>
              <div data-ouro-message-content="" style={{ padding: "8px 12px", borderRadius: 12, background: "var(--primary)", color: "var(--primary-foreground)" }}>Opted out right</div>
            </article>
          </div>
        </div>
      </div>
      <div data-ouro-allow="floating-plane-tangent" data-ouro-allow-why="custom docked card layout" style={{ position: "absolute", left: 16, right: 16, bottom: 12 }}>
        <div data-ouro-composer-frame="" style={{ height: 44, borderRadius: 16, border: "1px solid var(--border)", background: "var(--background)", boxShadow: "var(--shadow-lg)" }} />
      </div>
    </div>
  ),
};

export function ChromeFixture({ name }: { name: string }) {
  return <section data-chrome-fixture={name}>{fixtures[name] ?? null}</section>;
}

export function ChromeFixturePage() {
  return (
    <main>
      {Object.keys(fixtures).map((name) => (
        <section key={name}>
          <h2>{name}</h2>
          {createElement(ChromeFixture, { name })}
        </section>
      ))}
    </main>
  );
}

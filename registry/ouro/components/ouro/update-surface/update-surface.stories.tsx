import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect, useState, type ReactNode } from "react";
import { Toaster } from "@/registry/ouro/components/ouro/toast/toaster";
import { announceUpdated, toast } from "@/registry/ouro/lib/ouro/toast";
import { UpdateChit, UpdateSurface, type UpdateSurfaceProps } from "@/registry/ouro/components/ouro/update-surface/update-surface";
import { updateStates } from "@/registry/ouro/components/ouro/update-surface/update-surface-styles";

// Layout here uses inline styles and the theme's CSS variables (shadcn's names).

function Surface({ children }: { children: ReactNode }) {
  return <div style={{ background: "var(--background)", color: "var(--foreground)", padding: 16, display: "grid", gap: 12, maxWidth: 480 }}>{children}</div>;
}

const none = () => {};
const shared = { appName: "Tandem", current: "1.3.0", onCheck: none, onDownload: none, onRelaunch: none, onOpenRelease: none, onGoBack: none } as const;
const notes = { version: "1.4.0", text: "Faster startup.\nA calmer update surface." };

const cases: Record<(typeof updateStates)[number], Partial<UpdateSurfaceProps>> = {
  notChecked: {},
  checking: {},
  current: { checkedAt: "Checked 9:41 AM", channel: "stable", back: { version: "1.2.0" } },
  updateAvailable: { version: "1.4.0", whatsNew: notes },
  installing: { version: "1.4.0", progress: 0.4, message: "Downloading from the update server" },
  readyToRelaunch: { version: "1.4.0", whatsNew: notes },
  installed: { version: "1.4.0", whatsNew: notes },
  unavailable: { message: "This build is managed by your organization." },
  failed: { version: "1.4.0", warning: "No network connection." },
};

function Gallery({ presentation }: { presentation: "inline" | "prominent" }) {
  return (
    <Surface>
      {updateStates.map((state) => (
        <UpdateSurface key={state} {...shared} {...cases[state]} state={state} presentation={state === "installed" ? "inline" : presentation} />
      ))}
    </Surface>
  );
}

const meta = {
  title: "Feedback/UpdateSurface",
  component: UpdateSurface,
  parameters: { layout: "padded" },
  args: { state: "updateAvailable", appName: "Tandem", current: "1.3.0", version: "1.4.0" },
} satisfies Meta<typeof UpdateSurface>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Try every prop. */
export const Playground: Story = { render: (args) => <Surface><UpdateSurface {...args} onDownload={none} onCheck={none} /></Surface> };

/** All nine states, as an About or settings row. */
export const Inline: Story = { parameters: { screenshot: { name: "update-surface-inline", forcedColors: true } }, render: () => <Gallery presentation="inline" /> };

/** Non-modal banners, with the installed state kept inline. */
export const Prominent: Story = { parameters: { screenshot: { name: "update-surface-prominent", forcedColors: true } }, render: () => <Gallery presentation="prominent" /> };

/** A download whose size is unknown: the bar is indeterminate. */
export const InstallingIndeterminate: Story = {
  render: () => <Surface><UpdateSurface {...shared} state="installing" version="1.4.0" presentation="prominent" /></Surface>,
};

function Restarted() {
  useEffect(() => {
    const id = announceUpdated({ appName: "Tandem", version: "1.4.0", onOpenRelease: none });
    return () => toast.dismiss(id);
  }, []);
  return <Surface><UpdateSurface appName="Tandem" state="installed" current="1.4.0" version="1.4.0" /><Toaster /></Surface>;
}

/** After restart, a small toast confirms the update; About keeps the installed version. */
export const AfterRestart: Story = {
  render: () => <Restarted />,
};

/** Installed information belongs in About or settings. */
export const InstalledSettings: Story = {
  parameters: { screenshot: { name: "update-surface-installed" } },
  render: () => <Surface><UpdateSurface {...shared} state="installed" version="1.4.0" whatsNew={notes} /></Surface>,
};

function Live() {
  const [state, setState] = useState<UpdateSurfaceProps["state"]>("notChecked");
  return (
    <Surface>
      <UpdateSurface {...shared} state={state} version="1.4.0" presentation={state === "installed" ? "inline" : "prominent"} onCheck={() => setState("updateAvailable")} onDownload={() => setState("readyToRelaunch")} onRelaunch={() => {
        setState("installed");
        announceUpdated({ appName: "Tandem", version: "1.4.0", onOpenRelease: none });
      }} />
      <Toaster />
    </Surface>
  );
}

/** Press through the whole flow. */
export const Flow: Story = { render: () => <Live /> };

export const Chit: Story = {
  parameters: { screenshot: { name: "update-surface-chit", forcedColors: true } },
  render: () => (
    <Surface>
      {updateStates.map((state) => (
        <div key={state} style={{ minHeight: 28 }}>
          <UpdateChit state={state} version="1.4.0" onOpen={none} />
        </div>
      ))}
    </Surface>
  ),
};

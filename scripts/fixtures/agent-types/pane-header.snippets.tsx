// What agents write with pane-header: snippets whose cases are in pane-header.cases.ts.
import { PaneHeader } from "@/registry/ouro/components/ouro/pane-header/pane-header";

export const paneHeader01 = <PaneHeader title="Calendar" action={null} />;
export const paneHeader02 = <PaneHeader title="Calendar" floating flush />;
export const paneHeaderOk01 = <PaneHeader title="Calendar" controls={null} actions={null} className="px-4" />;
export const paneHeaderOk02 = <PaneHeader title="Calendar" flush scrolled={false} />;

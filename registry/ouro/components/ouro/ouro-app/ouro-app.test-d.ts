import { createElement, type ComponentProps } from "react";
import { expectTypeOf } from "vitest";
import { OuroApp, type OuroAppFallback, type OuroAppProps } from "@/registry/ouro/components/ouro/ouro-app/ouro-app";
import type { Brain } from "@/registry/ouro/lib/ouro/app-host-brain";
import { useRefusedEvent } from "@/registry/ouro/lib/ouro/use-refused-event";

declare const brain: Brain;
const worker = () => new Worker("/groceries.js");
expectTypeOf<ComponentProps<typeof OuroApp>>().toEqualTypeOf<OuroAppProps>();
expectTypeOf<OuroAppFallback["reason"]>().toEqualTypeOf<"store-in-use" | "version" | "brain-stopped" | "bad-starts">();
expectTypeOf(useRefusedEvent).parameter(1).toEqualTypeOf<(event: string) => void>();
createElement(OuroApp, { name: "groceries", appVersion: "1", worker });
createElement(OuroApp, { name: "groceries", appVersion: "1", brain });
// @ts-expect-error The shared code runs in a Worker or in the page, and not both.
createElement(OuroApp, { name: "groceries", appVersion: "1", brain, worker });
// @ts-expect-error Something has to run the shared code.
createElement(OuroApp, { name: "groceries", appVersion: "1" });
// @ts-expect-error The name is where the app's storage is found again.
createElement(OuroApp, { appVersion: "1", worker });
// @ts-expect-error A job of the app's own is named App. and something.
createElement(OuroApp, { name: "groceries", appVersion: "1", worker, appJobs: { Print: () => null } });

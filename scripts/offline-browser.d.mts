import type { playwright } from "@vitest/browser-playwright";
import type { TestProjectInlineConfiguration } from "vitest/config";

/** A Playwright `proxy` that refuses every address but this machine's: nothing listens on the discard port. */
export const offlineProxy: { server: string; bypass: string };

/** Vitest projects with every browser they launch behind `offlineProxy`, keeping their other options. */
export function offlineProjects(projects: TestProjectInlineConfiguration[], provider: typeof playwright): TestProjectInlineConfiguration[];

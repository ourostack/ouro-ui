/**
 * Chromium flags that keep macOS from prompting for Keychain ("Chromium Safe Storage")
 * during unattended headless or headed runs.
 */
export const CHROMIUM_KEYCHAIN_ARGS = ["--use-mock-keychain", "--password-store=basic"];

/** Returns Playwright launch options with Chromium's mock-keychain flags merged into `args`. */
export function chromiumLaunchOptions(options = {}) {
  const existing = options.args ?? [];
  const args = [...existing, ...CHROMIUM_KEYCHAIN_ARGS.filter((flag) => !existing.includes(flag))];
  return { ...options, args };
}

/** Launches a Playwright BrowserType, adding mock-keychain flags whenever it is Chromium. */
export function launchBrowser(browserType, options = {}) {
  return browserType.launch(browserType.name() === "chromium" ? chromiumLaunchOptions(options) : options);
}

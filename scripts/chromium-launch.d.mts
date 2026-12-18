import type { Browser, BrowserType, LaunchOptions } from "playwright";

export declare const CHROMIUM_KEYCHAIN_ARGS: string[];
export declare function chromiumLaunchOptions(options?: LaunchOptions): LaunchOptions;
export declare function launchBrowser(browserType: BrowserType, options?: LaunchOptions): Promise<Browser>;

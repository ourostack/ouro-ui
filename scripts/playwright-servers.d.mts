export function parsePlaywrightArgs(argv?: readonly string[]): {
  recognized: boolean;
  specs: string[];
  projects: string[];
};

export function e2eServersNeeded(argv?: readonly string[]): {
  storybook: boolean;
  site: boolean;
};

export function latencyServersNeeded(argv?: readonly string[]): {
  sitePreview: boolean;
  patterns: boolean;
  webkitPages: boolean;
};

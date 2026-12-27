// Keeps the browsers our tests run on this machine. A test uses a story's or a page's links as a person would, and a
// link that opens a new tab loads its real address: until #7198 the conformance shards opened three pages of the live
// docs on every CI run. With this proxy a browser reaches only loopback addresses, where every page under test is served,
// and any other request fails at once, as it would offline. A test that needs another site's answer routes it itself
// (`page.route`), which never reaches the proxy.

/**
 * A Playwright `proxy` that refuses every address but this machine's: nothing listens on the discard port. The IPv6
 * loopback is listed twice because WebKit reads `[::1]` on macOS and `::1` on Linux, and passes over the other.
 */
export const offlineProxy = { server: "http://127.0.0.1:9", bypass: "localhost,*.localhost,127.0.0.1,[::1],::1" };

/**
 * Vitest projects with every browser they launch behind `offlineProxy`, keeping their other options. `playwright` is
 * `@vitest/browser-playwright`'s, passed in so the Playwright configs that import this file never load Vitest.
 */
export function offlineProjects(projects, playwright) {
  const offlineProvider = ({ options = {} }) => playwright({ ...options, launchOptions: { ...options.launchOptions, proxy: offlineProxy } });
  return projects.map((project) => {
    const { browser } = project.test;
    return {
      ...project,
      test: {
        ...project.test,
        browser: {
          ...browser,
          ...(browser.provider ? { provider: offlineProvider(browser.provider) } : {}),
          instances: browser.instances.map((instance) => (instance.provider ? { ...instance, provider: offlineProvider(instance.provider) } : instance)),
        },
      },
    };
  });
}

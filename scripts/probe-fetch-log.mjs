// Probe only (#6855): records every request shadcn makes to GitHub, with its status, in PROBE_FETCH_LOG.
import { appendFileSync } from "node:fs";

const inner = globalThis.fetch;
const out = process.env.PROBE_FETCH_LOG;
globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const response = await inner(input, init);
  if (out && /github(usercontent)?\.com/.test(url)) appendFileSync(out, `${response.status} ${url}\n`);
  return response;
};

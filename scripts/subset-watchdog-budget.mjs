import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export function watchdogSeconds(startedAt, now = Date.now()) {
  const start = Date.parse(startedAt);
  if (!Number.isFinite(start) || !Number.isFinite(now) || start > now) throw new Error("Invalid job start time");
  return Math.max(0, Math.min(660, Math.floor((start + 900_000 - 120_000 - now) / 1000)));
}

export async function jobWatchdogSeconds({ apiUrl, repository, jobId, token, fetchJob = globalThis.fetch, now = Date.now }) {
  if (!apiUrl || !repository || !/^\d+$/.test(jobId ?? "") || !token) throw new Error("Missing job API configuration");
  const response = await fetchJob(`${apiUrl}/repos/${repository}/actions/jobs/${jobId}`, {
    headers: { Authorization: ["Bearer", token].join(" "), Accept: "application/vnd.github+json" },
    signal: globalThis.AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Job API returned ${response.status}`);
  const job = await response.json();
  const seconds = watchdogSeconds(job.started_at, now());
  if (seconds === 0) throw new Error("No coverage time remains after reserving 120 seconds for evidence");
  return seconds;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const seconds = await jobWatchdogSeconds({
      apiUrl: process.env.GITHUB_API_URL,
      repository: process.env.GITHUB_REPOSITORY,
      jobId: process.env.JOB_ID,
      token: process.env.GH_TOKEN,
    });
    console.error(`Coverage watchdog: ${seconds}s remaining, with 120s reserved for evidence.`);
    console.log(seconds);
  } catch (error) {
    const message = `Coverage watchdog budget unavailable: ${error.message}`;
    const report = join(process.env.RUNNER_TEMP, "watchdog/report.txt");
    mkdirSync(dirname(report), { recursive: true });
    writeFileSync(report, `${message}\n`);
    console.error(`::error::${message}`);
    process.exitCode = 1;
  }
}

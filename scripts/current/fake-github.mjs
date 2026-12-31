// A GitHub in memory, for Ouro Current: one repository with its refs, commits, trees, blobs and pull requests,
// answering the requests keepRepo makes. current.test.mjs runs Current against it, and local-update.mjs runs it on an
// app on disk, as an update reaches a product (the install test's current variant).
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { BRANCH } from "./current.mjs";
import { createGitHub } from "./github.mjs";

const sha256 = (value) => createHash("sha256").update(value).digest("hex");

/** A gzipped tar like GitHub's: one top folder, and a pax record for a long name. */
export function tarball(files) {
  const blocks = [];
  const header = (name, size, type) => {
    const block = Buffer.alloc(512);
    block.write(name.slice(0, 99), 0);
    block.write(size.toString(8).padStart(11, "0"), 124);
    block.write(type, 156);
    return block;
  };
  const pad = (bytes) => Buffer.concat([bytes, Buffer.alloc((512 - (bytes.length % 512)) % 512)]);
  for (const [path, content] of Object.entries(files)) {
    const name = `ourostack-ouro-ui-abc123/${path}`;
    const bytes = Buffer.from(content);
    if (name.length > 99) {
      const rest = ` path=${name}\n`;
      let size = rest.length + 2;
      while (String(size).length + rest.length !== size) size = String(size).length + rest.length;
      const pax = Buffer.from(`${size}${rest}`);
      blocks.push(header("pax", pax.length, "x"), pad(pax));
    }
    blocks.push(header(name, bytes.length, "0"), pad(bytes));
  }
  blocks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(blocks));
}

// ---- A GitHub in memory: one repository, its refs, commits, trees, blobs and pull requests ----------------

export function fakeRepo(files, { mergeMethods = ["SQUASH"], latestRelease = null, tags = [], name = "o/r", owner = "o", queued = () => false, dispatch = 204, review = 201, disarmFails = false, lostCreate = false, checks = null, isPrivate = false, refusal = "Resource not accessible by integration" } = {}) {
  // What land.mjs meets, for a test to set: what GitHub says of the pull request, whether its base has a merge queue or
  // requires a check, its unfinished runs, and when its last commit was made.
  const merging = { state: null, queue: false, requires: true, running: false, committed: "2026-12-31T00:00:00Z" };
  let next = 1;
  const id = () => `${(next++).toString(16).padStart(40, "0")}`;
  const blobs = new Map();
  const trees = new Map();
  const commits = new Map();
  const refs = new Map();
  const pulls = [];
  const calls = [];
  const comments = [];
  const blob = (content) => {
    const sha = sha256(content).slice(0, 40);
    blobs.set(sha, Buffer.from(content));
    return sha;
  };
  const tree = (entries) => {
    const sha = sha256(JSON.stringify([...entries].sort())).slice(0, 40);
    trees.set(sha, new Map(entries));
    return sha;
  };
  const root = tree(Object.entries(files).map(([path, text]) => [path, blob(text)]));
  const main = id();
  commits.set(main, { tree: root, parents: [] });
  refs.set("main", main);
  const ok = (data, status = 200) => ({ status, headers: new Map(), text: async () => JSON.stringify(data), arrayBuffer: async () => Buffer.from(JSON.stringify(data)) });
  const missing = () => ({ status: 404, headers: new Map(), text: async () => "Not Found" });
  const fetch = async (url, init) => {
    const path = url.replace("https://api.github.com/", "").replace(`repos/${name}`, "repos/o/r");
    const method = init.method;
    const input = init.body ? JSON.parse(init.body) : null;
    calls.push(`${method} ${path}`);
    let match;
    if (method === "GET" && path === "repos/o/r") return ok({ default_branch: "main", private: isPrivate, owner: { login: owner } });
    if ((match = /^repos\/o\/r\/git\/ref\/heads\/(.+)$/.exec(path)) && method === "GET") {
      const name = decodeURIComponent(match[1]);
      return refs.has(name) ? ok({ object: { sha: refs.get(name) } }) : missing();
    }
    if ((match = /^repos\/o\/r\/git\/trees\/([^?]+)\?recursive=1$/.exec(path))) {
      const sha = commits.get(match[1])?.tree ?? match[1];
      return ok({ sha, truncated: false, tree: [...trees.get(sha)].map(([p, s]) => ({ path: p, type: "blob", sha: s })) });
    }
    if ((match = /^repos\/o\/r\/git\/blobs\/(.+)$/.exec(path)) && method === "GET") return ok({ content: blobs.get(match[1]).toString("base64") });
    if ((match = /^repos\/o\/r\/compare\/([0-9a-f]+)\.\.\.(.+)$/.exec(path))) {
      const head = refs.get(decodeURIComponent(match[2])) ?? match[2];
      const seen = new Set();
      const walk = [head];
      while (walk.length) {
        const sha = walk.pop();
        if (seen.has(sha)) continue;
        seen.add(sha);
        walk.push(...(commits.get(sha)?.parents ?? []));
      }
      return ok({ status: match[1] === head ? "identical" : seen.has(match[1]) ? "ahead" : "diverged" });
    }
    if ((match = /^repos\/o\/r\/git\/commits\/(.+)$/.exec(path)) && method === "GET") {
      const commit = commits.get(match[1]);
      return ok({ sha: match[1], message: commit.message, tree: { sha: commit.tree }, parents: commit.parents.map((sha) => ({ sha })) });
    }
    if (path === "repos/o/r/git/blobs") return ok({ sha: blob(Buffer.from(input.content, "base64")) }, 201);
    if (path === "repos/o/r/git/trees") {
      const base = new Map(trees.get(input.base_tree));
      for (const entry of input.tree) {
        if (entry.sha === null) base.delete(entry.path);
        else base.set(entry.path, entry.sha);
      }
      return ok({ sha: tree([...base]) }, 201);
    }
    if (path === "repos/o/r/git/commits") {
      const sha = id();
      commits.set(sha, { tree: input.tree, parents: input.parents, message: input.message });
      return ok({ sha }, 201);
    }
    if (path === "repos/o/r/git/refs" && method === "POST") {
      refs.set(input.ref.replace("refs/heads/", ""), input.sha);
      return ok({}, 201);
    }
    if ((match = /^repos\/o\/r\/git\/refs\/heads\/(.+)$/.exec(path)) && method === "PATCH") {
      // GitHub's answer for the branch of a pull request in a merge queue.
      if (queued()) return { status: 422, headers: new Map(), text: async () => JSON.stringify({ message: "A pull request for this branch has been added to a merge queue. Branches that\nare queued for merging cannot be updated. To modify this branch, dequeue the\nassociated pull request.\n" }) };
      refs.set(match[1], input.sha);
      for (const pr of pulls) if (pr.head.ref === match[1]) pr.head.sha = input.sha;
      return ok({});
    }
    if ((match = /^repos\/o\/r\/contents\/([^?]+)\?ref=(.+)$/.exec(path)) && method === "GET") {
      const sha = trees.get(commits.get(match[2]).tree).get(decodeURIComponent(match[1]));
      return sha ? ok({ content: blobs.get(sha).toString("base64") }) : missing();
    }
    if ((match = /^repos\/o\/r\/tarball\/(.+)$/.exec(path)) && method === "GET") {
      const at = [...trees.get(commits.get(match[1]).tree)].map(([p, s]) => [p, blobs.get(s).toString("utf8")]);
      return { status: 200, headers: new Map(), arrayBuffer: async () => tarball(Object.fromEntries(at)) };
    }
    if ((match = /^repos\/o\/r\/git\/ref\/tags\/(.+)$/.exec(path)) && method === "GET") {
      const tag = decodeURIComponent(match[1]);
      return tags.includes(tag) ? ok({ ref: `refs/tags/${tag}` }) : missing();
    }
    if (path === "repos/o/r/releases/latest") return latestRelease ? ok({ tag_name: latestRelease }) : missing();
    if (path.startsWith("repos/o/r/pulls?state=open")) return ok(pulls.filter((pr) => pr.state === "open"));
    if (path === "repos/o/r/pulls" && method === "POST") {
      // GitHub's answer to a second request to open a pull request for a head that has one.
      if (pulls.some((item) => item.state === "open")) return { status: 422, headers: new Map(), text: async () => JSON.stringify({ message: "Validation Failed", errors: [{ message: "A pull request already exists for o:ouro-current/update." }] }) };
      const pr = { number: pulls.length + 1, node_id: `PR${pulls.length + 1}`, html_url: `https://example.test/pull/${pulls.length + 1}`, state: "open", title: input.title, body: input.body, head: { ref: input.head, sha: refs.get(input.head), repo: { full_name: name } }, autoMerge: null };
      pulls.push(pr);
      // The pull request opened, but the answer was lost on the way.
      if (lostCreate && pulls.length === 1) return { status: 502, headers: new Map(), text: async () => "Bad Gateway" };
      return ok(pr, 201);
    }
    if (path === "repos/o/r/rules/branches/main?per_page=100") return ok(merging.requires ? [{ type: "required_status_checks", parameters: {} }] : []);
    if (path.startsWith("repos/o/r/actions/runs?head_sha=")) return ok({ workflow_runs: [{ status: merging.running ? "in_progress" : "completed" }] });
    if ((match = /^repos\/o\/r\/pulls\/(\d+)\/merge$/.exec(path)) && method === "PUT") {
      const pr = pulls[Number(match[1]) - 1];
      if (input.sha !== pr.head.sha) return { status: 409, headers: new Map(), text: async () => JSON.stringify({ message: "Head branch was modified. Review and try the merge again." }) };
      if (!mergeMethods.includes(input.merge_method.toUpperCase())) return { status: 405, headers: new Map(), text: async () => JSON.stringify({ message: `${input.merge_method} merges are not allowed on this repository.` }) };
      Object.assign(pr, { state: "closed", merged: input.merge_method, mergeCommit: { headline: input.commit_title, body: input.commit_message } });
      return ok({ merged: true });
    }
    if ((match = /^repos\/o\/r\/pulls\/(\d+)\/update-branch$/.exec(path)) && method === "PUT") {
      const pr = pulls[Number(match[1]) - 1];
      if (merging.updateRefused) return { status: 403, headers: new Map(), text: async () => JSON.stringify({ message: "Resource not accessible by integration" }) };
      if (input.expected_head_sha !== pr.head.sha) return { status: 422, headers: new Map(), text: async () => JSON.stringify({ message: "expected head sha didn't match current head ref." }) };
      const sha = id();
      commits.set(sha, { tree: commits.get(pr.head.sha).tree, parents: [pr.head.sha, refs.get("main")], message: `Merge branch 'main' into ${pr.head.ref}` });
      refs.set(pr.head.ref, sha);
      pr.head.sha = sha;
      return ok({ message: "Updating pull request branch." }, 202);
    }
    if ((match = /^repos\/o\/r\/pulls\/(\d+)$/.exec(path)) && method === "GET") return ok(pulls[Number(match[1]) - 1]);
    if ((match = /^repos\/o\/r\/pulls\/(\d+)$/.exec(path)) && method === "PATCH") {
      const pr = pulls[Number(match[1]) - 1];
      Object.assign(pr, input);
      return ok(pr);
    }
    if (path === "repos/o/r/dispatches" && method === "POST") {
      calls.push(`repository_dispatch ${input.event_type} ${input.client_payload.sha}${dispatch < 400 ? "" : ` refused ${dispatch}`}`);
      return dispatch < 400 ? ok({}, dispatch) : ok({ message: "Resource not accessible by integration" }, dispatch);
    }
    if ((match = /^repos\/o\/r\/pulls\/(\d+)\/requested_reviewers$/.exec(path)) && method === "POST") {
      const refused = typeof review === "function" ? review() : review;
      if (refused >= 400) return { status: refused, headers: new Map(), text: async () => JSON.stringify({ message: "Reviews may only be requested from collaborators" }) };
      const pr = pulls[Number(match[1]) - 1];
      pr.requested_teams = [...new Map([...(pr.requested_teams ?? []), ...input.team_reviewers.map((slug) => ({ slug }))].map((team) => [team.slug, team])).values()];
      calls.push(`requested ${input.team_reviewers.join(",")} on ${pr.number}`);
      return ok(pr, 201);
    }
    if (/^repos\/o\/r\/pulls\/\d+\/reviews$/.test(path) && method === "GET") return ok([]);
    if (/^repos\/o\/r\/issues\/\d+\/comments$/.test(path)) {
      comments.push(input.body);
      return ok({}, 201);
    }
    if (path === "graphql" && input.query.includes("statusCheckRollup")) {
      // `checks(sha)` lists a commit's checks; without it, or when it gives none, this token may not read them. The two
      // refusals are GitHub's own, met by queries this file once let through.
      if (!/isRequired\(pullRequestNumber: \$number\)/.test(input.query) || !input.variables.number) return ok({ errors: [{ message: "A pull request ID or pull request number is required." }] });
      if (/\bapp\s*\{/.test(input.query)) return ok({ errors: [{ message: "Resource protected by organization SAML enforcement. You must grant your OAuth token access to this organization." }] });
      const nodes = checks?.(input.variables.oid);
      if (!nodes) return ok({ errors: [{ message: refusal }] });
      return ok({ data: { repository: { object: { parents: { nodes: (commits.get(input.variables.oid)?.parents ?? []).slice(0, 1).map((oid) => ({ oid })) }, statusCheckRollup: { contexts: { pageInfo: { hasNextPage: false, endCursor: null }, nodes } } } } } });
    }
    if (path === "graphql" && input.query.includes("mergeStateStatus")) {
      const rules = trees.get(commits.get(refs.get("main")).tree).get(".github/ouro-current.json");
      const nodes = pulls.filter((pr) => pr.state === "open").map((pr) => ({
        id: pr.node_id, number: pr.number, title: pr.title, body: pr.body, isDraft: Boolean(pr.draft), isInMergeQueue: Boolean(pr.queued), isCrossRepository: false,
        mergeStateStatus: merging.state, headRefOid: pr.head.sha, baseRefName: pr.base ?? "main",
        autoMergeRequest: pr.auto_merge ? { enabledBy: { login: pr.auto_merge.enabled_by?.login ?? "ouro-current" } } : null,
        first: { nodes: [{ commit: { message: updateMessage(pr.head.sha) } }] },
        last: { nodes: [{ commit: { committedDate: merging.committed } }] },
        timelineItems: { nodes: pr.turnedOff ? [pr.turnedOff] : [] },
        comments: { nodes: pr.comments ?? [] },
      }));
      return ok({ data: { r0: { defaultBranchRef: { name: "main" }, rules: rules ? { text: blobs.get(rules).toString() } : null, pullRequests: { nodes } } } });
    }
    if (path === "graphql" && input.query.includes("refUpdateRule")) return ok({ data: { repository: { ref: { refUpdateRule: null } } } });
    if (path === "graphql") {
      const pr = pulls.find((item) => item.node_id === input.variables.id);
      if (input.query.includes("disablePullRequestAutoMerge")) {
        if (disarmFails) return ok({ errors: [{ message: "Pull request is in a merge queue" }] });
        calls.push(`disarm ${pr.number} at ${refs.get(BRANCH)}`);
        pr.autoMerge = null;
        pr.auto_merge = null;
        pr.turnedOff = { reasonCode: "manually_disabled", actor: { login: "ouro-current" } };
        return ok({ data: { disablePullRequestAutoMerge: { clientMutationId: null } } });
      }
      if (input.query.includes("timelineItems")) return ok({ data: { node: { timelineItems: { nodes: pr.turnedOff ? [pr.turnedOff] : [] } } } });
      calls.push(`arm ${pr.number} at ${refs.get(BRANCH)}`);
      if (!mergeMethods.includes(input.variables.method)) return ok({ errors: [{ message: `Merge method ${input.variables.method.toLowerCase()} merging is not allowed on this repository` }] });
      if (merging.state === "CLEAN" && !merging.queue) return ok({ errors: [{ message: "Pull request Pull request is in clean status" }] });
      pr.autoMerge = input.variables.method;
      pr.queued = merging.state === "CLEAN";
      pr.auto_merge = { merge_method: input.variables.method.toLowerCase() };
      pr.mergeCommit = { headline: input.variables.headline, body: input.variables.body };
      return ok({ data: { enablePullRequestAutoMerge: { clientMutationId: null } } });
    }
    throw new Error(`fake GitHub has no ${method} ${path}`);
  };
  /** The message of a branch's first own commit, below any merges of main into it. */
  const updateMessage = (sha) => (commits.get(sha).parents.length > 1 ? updateMessage(commits.get(sha).parents[0]) : commits.get(sha).message);
  const fileAt = (ref, path) => blobs.get(trees.get(commits.get(refs.get(ref)).tree).get(path))?.toString();
  /** Every file on a branch, as a Map of path to bytes. */
  const filesAt = (ref) => new Map([...trees.get(commits.get(refs.get(ref)).tree)].map(([path, sha]) => [path, blobs.get(sha)]));
  return { fetch, gh: createGitHub({ token: "t", fetch, sleep: async () => {} }), commitTree: (sha) => commits.get(sha).tree, refs, pulls, merging, calls, comments, fileAt, filesAt, setMain: (changes) => {
    const base = new Map(trees.get(commits.get(refs.get("main")).tree));
    for (const [path, text] of Object.entries(changes)) base.set(path, blob(text));
    const sha = id();
    commits.set(sha, { tree: tree([...base]), parents: [refs.get("main")] });
    refs.set("main", sha);
  } };
}

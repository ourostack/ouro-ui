import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { test } from "node:test";
import { GitHubError, createGitHub } from "./github.mjs";

const noSleep = async () => {};

test("createGitHub retries a GET 200 when response.text() drops mid-stream (terminated)", async () => {
  let calls = 0;
  const gh = createGitHub({
    sleep: noSleep,
    fetch: async () => {
      calls += 1;
      if (calls === 1) {
        return {
          status: 200,
          headers: new Map(),
          text: async () => {
            throw new TypeError("terminated");
          },
        };
      }
      return { status: 200, headers: new Map(), text: async () => '{"sha":"abc"}' };
    },
  });
  assert.deepEqual(await gh.get("repos/o/r/git/trees/main"), { sha: "abc" });
  assert.equal(calls, 2);
});

test("createGitHub retries a raw GET 200 when response.arrayBuffer() drops mid-stream", async () => {
  let calls = 0;
  const gh = createGitHub({
    sleep: noSleep,
    fetch: async () => {
      calls += 1;
      if (calls === 1) {
        return {
          status: 200,
          headers: new Map(),
          arrayBuffer: async () => {
            throw new TypeError("terminated");
          },
        };
      }
      return { status: 200, headers: new Map(), arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer };
    },
  });
  assert.deepEqual(await gh.get("repos/o/r/tarball/v1.0.0", { raw: true }), Buffer.from([1, 2, 3]));
  assert.equal(calls, 2);
});

test("createGitHub exhausts retries on persistent GET body drops with status 0", async () => {
  let calls = 0;
  const gh = createGitHub({
    sleep: noSleep,
    attempts: 3,
    fetch: async () => {
      calls += 1;
      return {
        status: 200,
        headers: new Map(),
        text: async () => {
          throw new TypeError("terminated");
        },
      };
    },
  });
  await assert.rejects(() => gh.get("repos/o/r/git/trees/main"), (error) => {
    assert.ok(error instanceof GitHubError);
    assert.equal(error.status, 0);
    assert.match(error.message, /terminated/);
    return true;
  });
  assert.equal(calls, 3);
});

test("createGitHub does not retry a GET 200 whose complete body is malformed JSON", async () => {
  let calls = 0;
  const gh = createGitHub({
    sleep: noSleep,
    fetch: async () => {
      calls += 1;
      return { status: 200, headers: new Map(), text: async () => "<html>not json</html>" };
    },
  });
  await assert.rejects(() => gh.get("repos/o/r"), (error) => {
    assert.ok(error instanceof GitHubError);
    assert.equal(error.status, 200);
    return true;
  });
  assert.equal(calls, 1);
});

test("createGitHub does not retry a non-GET 200 or 201 whose body stream drops after headers", async () => {
  for (const [method, status] of [["POST", 201], ["PATCH", 200], ["PUT", 200]]) {
    let calls = 0;
    const gh = createGitHub({
      sleep: noSleep,
      fetch: async () => {
        calls += 1;
        return {
          status,
          headers: new Map(),
          text: async () => {
            throw new TypeError("terminated");
          },
        };
      },
    });
    await assert.rejects(() => gh.request(method, "repos/o/r/pulls", { title: "x" }), (error) => {
      assert.ok(error instanceof GitHubError);
      assert.equal(error.status, status);
      assert.match(error.message, /terminated/);
      return true;
    });
    assert.equal(calls, 1, `${method} must not retry after ${status} headers`);
  }
});

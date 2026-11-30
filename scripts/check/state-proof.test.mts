import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyStateShares, type StateProof } from "../../registry/ouro/check/state-proof.ts";

const share = (index: number, targets = ["row", "button"], revealed = ["row", "button", "action"]): StateProof => ({
  partition: { index, count: 4 },
  targets,
  shared: [{ path: index % 2 ? "other row" : "row", targets: revealed }],
});

test("state shares accept matching snapshots in each group, in any report order", () => {
  assert.doesNotThrow(() => verifyStateShares([share(3), share(0), share(2), share(1)]));
});

test("state shares reject a missing or repeated partition", () => {
  assert.throws(() => verifyStateShares([]), /missing.*partition/i);
  assert.throws(() => verifyStateShares([share(0), share(1), share(2)]), /missing.*partition/i);
  assert.throws(() => verifyStateShares([share(0), share(1), share(2), share(2)]), /repeated.*partition/i);
});

test("state shares reject invalid partition metadata or evidence", () => {
  assert.throws(() => verifyStateShares([{ ...share(0), partition: { index: 0, count: 0 } }]), /missing.*partition/i);
  assert.throws(() => verifyStateShares([share(0), { ...share(1), partition: { index: 1, count: 3 } }]), /invalid.*partition/i);
  assert.throws(() => verifyStateShares([share(0), { ...share(1), targets: JSON.parse("null") }]), /invalid.*evidence/i);
});

test("state shares reject a different initial target inventory", () => {
  assert.throws(
    () => verifyStateShares([share(0), share(1), share(2, ["inserted row", "row", "button"]), share(3)]),
    /initial.*targets.*unsharded/i,
  );
});

test("state shares reject a reveal present on only one runner", () => {
  assert.throws(
    () => verifyStateShares([share(0), share(1), share(2, undefined, ["row", "button"]), share(3)]),
    /reveal.*unsharded/i,
  );
});

test("state shares reject a missing shared path", () => {
  const missing = { ...share(2), shared: [] };
  assert.throws(() => verifyStateShares([share(0), share(1), missing, share(3)]), /reveal.*unsharded/i);
});

# Changes in this release

- New: an Ouro AX error can say what refused the call. [`AxErrorShape` takes `blocked: { by, why }`](registry/ouro/ax/problem.test.mts "verify:testExists(registry/ouro/ax/problem.test.mts::a refusal by something else names what blocked it and why, before the fix)") for a sandbox, a permission or a locked keychain, and the one line reads `<thing>: <problem>. Blocked by <by>: <why>. Fix: <fix>.`

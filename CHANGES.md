# Changes in this release

- Ouro Feel [times a settle from its own baseline read](scripts/feel-precision.test.mjs "verify:testExists(scripts/feel-precision.test.mjs::settle jumps: a long frame before a new baseline does not obscure its steps, but a long interval after it remains unmeasured (#8083))"), so a long frame before that read does not make its later steps unmeasured; a long interval after the baseline still does.

# Changes in this release

- Changed: [Ouro check weighs each page's `inpAt` visit higher when dealing weighted shards](registry/ouro/check/run.ts "verify:testExists(scripts/check/check-pages.test.mts::Ouro check > dealUnits scales a unit by its own weight, so heavy inpAt visits spread across even shard counts instead of landing on one parity)"), so even shard counts balance light and dark visits evenly.

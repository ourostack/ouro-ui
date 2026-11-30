# Changes in this release

- Fixed: comment-only source edits no longer run [an empty mutation shard's full dry run](scripts/mutation.test.mjs "verify:testExists(scripts/mutation.test.mjs::shardUnits skips comment-only changes without mistaking multiline strings for comments)").

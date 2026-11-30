# Changes in this release

- New: Ouro AX `defineCli({ agents })` declares whether an agent works as the person or has its own identity, `help` and `help --json` list the kinds, and a receipt's `kind` says which one acted.
- Changed: the pre-push hook now runs the attribution check on the commits being pushed, so a worktree with the wrong git identity is caught before CI.

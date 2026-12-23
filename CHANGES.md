# Changes in this release

- Fix: in Ouro AX, a command that describes a flag the tool also shares shows its own description in its help, instead of the shared one under "Also takes".
- Fix: Ouro AX answers an unknown `--dry-run` with the command's help, not with the same command minus `--dry-run`, which would act for real.
- Fixed: a list opened with `find` whose code arrives after the hold now opens at the match's message instead of at the end of the list.

# Changes in this release

- New: Ouro AX `defineCli({ switches })` declares a switch only the person turns on, and a command's `needs` names it: help and `help --json` say which commands need it, `switchStatus` gives a status command the state of the switches, and a call while it is off is refused (`switch-off`) with why and where the person turns it on.

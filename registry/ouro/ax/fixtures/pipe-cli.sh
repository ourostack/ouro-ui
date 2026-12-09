#!/bin/sh
# A native tool's behaviour: a write to a pipe whose reader is gone ends it with SIGPIPE, which it did right to do.
# It writes until the write fails. The X-ray closes the reader before the tool has started, so the first write fails;
# the bound only ends a call whose reader stays open, which would otherwise write until its timeout.
i=0
while [ "$i" -lt 20000 ] && printf 'pipe: a tool\n\nExit codes: 0 done, 1 failed\n'; do i=$((i + 1)); done

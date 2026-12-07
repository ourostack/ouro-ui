#!/bin/sh
# A native tool's behaviour: a write to a pipe whose reader is gone ends it with SIGPIPE, which it did right to do.
# It writes until the write fails, so it meets the closed pipe however late the reader closes it.
while printf 'pipe: a tool\n\nExit codes: 0 done, 1 failed\n'; do :; done

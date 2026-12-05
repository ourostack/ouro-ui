#!/bin/sh
# A native tool's behaviour: a write to a pipe whose reader is gone ends it with SIGPIPE, which it did right to do.
printf 'pipe: a tool\n\nExit codes: 0 done, 1 failed\n'

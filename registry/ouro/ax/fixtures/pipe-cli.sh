#!/bin/sh
# A native tool's behaviour: a write to a pipe whose reader is gone ends it with SIGPIPE, which it did right to do.
# Held back so the X-ray has closed the pipe before this writes, or a fast run would finish before the reader went and miss SIGPIPE.
sleep 0.3
printf 'pipe: a tool\n\nExit codes: 0 done, 1 failed\n'

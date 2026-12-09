#!/bin/sh
# A native tool's behaviour: a write to a pipe whose reader is gone ends it with SIGPIPE, which it did right to do.
# The signal is raised directly, so the tool ends the same way however fast it starts and however loaded the machine is;
# a write that races the X-ray's close of the reader sometimes finished first and ended the tool another way.
kill -s PIPE $$

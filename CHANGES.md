# Changes in this release

- Fix: when a command prints a stack trace, Ouro AX's X-ray [reports the error and its first frames](registry/ouro/ax/xray.test.mts "verify:fileLine(registry/ouro/ax/xray.test.mts, /The error and where it came from, not the source excerpt Node prints first/)"). It used to report the source lines Node prints above the error, which left the error itself out.

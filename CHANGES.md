# Changes in this release

- Test kit: `ouroTestProjects` launches WebKit with Skia painting on the CPU ([`WEBKIT_SKIA_ENABLE_CPU_RENDERING=1`](https://wpewebkit.org/reference/stable/wpe-webkit-2.0/environment-variables.html "verify:urlOk(https://wpewebkit.org/reference/stable/wpe-webkit-2.0/environment-variables.html)")), so on a Linux CI machine a test's first open popup no longer waits for WebKit to compile a GPU shader for its shadow before its transition draws.

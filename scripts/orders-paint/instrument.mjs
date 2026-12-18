import assert from "node:assert/strict";

// Vite transform for the diagnostic client only. No change to the installed files or call order.
export function instrument(source, part) {
  const insert = (needle, before, after = "") => {
    assert.equal(source.split(needle).length, 2, `${part}: unique anchor expected: ${needle}`);
    source = source.replace(needle, () => before + needle + after);
  };
  if (part === "dom") {
    insert("  let reobserveFrame = -1;", `
    const watcher = globalThis.__orders?.mount(referenceEl, floating);
    let waitingForFloating = false;
`);
    insert("      let [firstEntry] = _ref;", `
      const redelivery = waitingForFloating && _ref.some(entry => entry.target === floating);
      if (redelivery) waitingForFloating = false;
      watcher?.notify(redelivery ? "re-observation" : "resize", _ref);
`);
    insert("(_resizeObserver = resizeObserver) == null || _resizeObserver.observe(floating);", `
          if (resizeObserver) {
            waitingForFloating = true;
            watcher?.reobserve();
          }
          `);
    insert("\n  update();\n  return () => {", '\n  watcher?.notify("immediate");', "\n    watcher?.detach();");
    insert("export { arrow, autoPlacement,", `
if (globalThis.__orders) globalThis.__orders.tools = {autoUpdate, computePosition, flip};
`);
  } else if (part === "core") {
    insert("  const platformWithDetectOverflow = platform.detectOverflow ? platform : {", `
  const orderPass = globalThis.__orders?.begin(floating, placement, strategy);
`);
    insert("  const middlewareData = {};", "", `
  if (orderPass) {
    orderPass.input = {reference: {...rects.reference}, floating: {...rects.floating}, rtl};
    globalThis.__orders.link(middlewareData, orderPass);
  }`);
    insert("    if (reset && resetCount < MAX_RESET_COUNT) {", "", `
      orderPass?.resets.push({name, placement: statefulPlacement, reset, rects});`);
    insert("          }) : reset.rects;", "", `
          if (orderPass) orderPass.resets.at(-1).newRects = rects;`);
    insert("      const nextDimensions = await platform.getDimensions(elements.floating);", "", `
      globalThis.__orders?.size(state.middlewareData, {placement:state.placement, width, height, availableWidth, availableHeight, nextDimensions});`);
    insert("  return {\n    x,\n    y,\n    placement: statefulPlacement,", `
  if (orderPass) {
    orderPass.result = {x, y, side:statefulPlacement.split("-")[0], placement:statefulPlacement, strategy, rects, middlewareData};
    orderPass.end = performance.now();
  }
`);
  } else if (part === "react-dom") {
    insert("        dataRef.current = fullData;", `
        globalThis.__orders?.flush(data.middlewareData);
`);
    insert("          setData(fullData);\n        });\n      }", "", `
      globalThis.__orders?.applied(data.middlewareData, floatingRef.current);`);
  } else {
    throw new Error(part);
  }
  return source;
}

export function tracePlugin() {
  const seen = new Set();
  return {
    name: "orders-pass-observer",
    enforce: "pre",
    transform(code, id) {
      const part = id.match(/\/@floating-ui\/(core|dom|react-dom)\/dist\/floating-ui\.\1\.mjs$/)?.[1];
      if (!part) return;
      seen.add(part);
      console.log("Observing", id);
      return { code: instrument(code, part), map: null };
    },
    buildEnd(error) {
      if (!error) assert.deepEqual([...seen].sort(), ["core", "dom", "react-dom"]);
    },
  };
}

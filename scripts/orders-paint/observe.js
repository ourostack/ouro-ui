(() => {
  const rows = [], mounts = new WeakMap(), byData = new WeakMap();
  let active, nextNode = 0;
  const nodes = new WeakMap();
  const now = () => performance.now();
  const stamp = (r, what) => performance.mark(`orders.${r.id}.${what}`).startTime;
  const paint = (entries) => {
    for (const e of entries) {
      const r = rows.find(row => e.identifier === `orders-${row.id}`);
      if (r) r.text.push({paintTime:e.paintTime, presentationTime:e.presentationTime, renderTime:e.renderTime, startTime:e.startTime, rect:e.intersectionRect?.toJSON()});
    }
  };
  const observer = new PerformanceObserver(list => paint(list.getEntries()));
  observer.observe({type:"element", buffered:false});
  document.addEventListener("pointerdown", e => {
    if (!e.isTrusted || !e.target.closest?.('[data-chapter-control="orders"]')) return;
    active = {id:rows.length+1, trusted:true, mounts:[], text:[], updates:[]};
    rows.push(active);
    active.down = stamp(active, "press");
  }, true);
  globalThis.__orders = {
    read() { paint(observer.takeRecords()); return rows; },
    mount(ref, el) {
      const control = el?.id === "orders-size-control";
      if (!control && (!active || !ref?.closest?.('[data-chapter-control="orders"]') || el?.dataset.ouro !== "menu-positioner")) return;
      const r = control ? {id:"control", mounts:[], text:[], updates:[]} : active;
      if (control) rows.push(r);
      if (!nodes.has(el)) nodes.set(el, ++nextNode);
      const m = {node:nodes.get(el), at:now(), reobserved:[]};
      r.mounts.push(m);
      // Text paint is observed by Chromium; neither a frame callback nor DOM attachment counts as paint.
      if (!control) {
        const label = el.querySelector("[data-ouro-menu-label]");
        m.label = label?.textContent;
        label?.setAttribute("elementtiming", `orders-${r.id}`);
      }
      const w = {r, m, ref};
      mounts.set(el, w);
      return {
        notify(cause, entries) {
          w.pending = {cause, at:now(), entries:entries?.map(entry => ({
            target:entry.target===ref ? "anchor" : "floating",
            content:entry.contentRect.toJSON(),
            border:Array.from(entry.borderBoxSize, box => [box.inlineSize,box.blockSize]),
          }))};
        },
        reobserve() { m.reobserved.push(now()); },
        detach() { m.detached = now(); if (mounts.get(el) === w) mounts.delete(el); },
      };
    },
    begin(el, placement, strategy) {
      const w = mounts.get(el);
      if (!w) return;
      const u = {node:w.m.node, ...w.pending, cause:w.pending?.cause ?? "other", requested:placement, strategy, resets:[], sizes:[], flush:false};
      w.pending = undefined;
      w.r.updates.push(u);
      u.start = stamp(w.r, `update${w.r.updates.length}`);
      return u;
    },
    link(data,u) { byData.set(data,u); },
    size(data,size) { byData.get(data)?.sizes.push(size); },
    flush(data) { const u=byData.get(data); if (u) u.flush=true; },
    applied(data,el) {
      const u=byData.get(data);
      if (u && el) {
        u.dom = {side:el.dataset.side, align:el.dataset.align, transform:el.style.transform, opacity:el.style.opacity, hidden:el.hidden};
        u.applied = now();
        const w=mounts.get(el);
        if (w && !w.r.positioned && !el.hidden && el.style.opacity !== "0") w.r.positioned=stamp(w.r,"positioned");
      }
    },
  };
})();

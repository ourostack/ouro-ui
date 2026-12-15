import { afterEach, describe, expect, it } from "vitest";
import { collectAccessibleNames, findAccessibleNameIssues, judgeAccessibleNames } from "@/registry/ouro/check/accessible-name-check";
import { nameFault, nameProblems, type NameProblem } from "@/registry/ouro/check/ouro-accessible-name.mts";
import vector from "./fixtures/accessible-name/accessible-names.cases.json";

// Ouro check's accessible-name rule (core's `name.well-formed` claim) in a real browser: every problem kind,
// W3C AccName & visible-label extraction, decorative/hidden exclusions, opt-out, and core's full case vector.

let stage: HTMLElement | null = null;

function mount(html: string): HTMLElement {
  stage?.remove();
  stage = document.createElement("div");
  stage.innerHTML = html;
  document.body.append(stage);
  return stage;
}

afterEach(() => {
  stage?.remove();
  stage = null;
});

describe("core accessible-name conformance cases in the browser", () => {
  it("passes every case from accessible-names.cases.json", () => {
    expect(vector.cases.length).toBeGreaterThan(0);
    for (const entry of vector.cases as Array<{ why: string; name: string; visible?: string; problems: NameProblem[] }>) {
      expect(nameProblems(entry.name, entry.visible), entry.why).toEqual(entry.problems);
      const fault = nameFault(entry.name, entry.visible);
      if (entry.problems.length === 0) expect(fault, entry.why).toBeUndefined();
      else expect(typeof fault, entry.why).toBe("string");
    }
  });
});

describe("findAccessibleNameIssues: controls and pictures", () => {
  it("reports empty, multi-line, symbol-only, machine-id and mismatched names on controls", () => {
    mount(`
      <button id="empty"><svg aria-hidden="true" width="16" height="16"></svg></button>
      <button id="spaces" aria-label="   "></button>
      <button id="multiline" aria-label="Save&#10;changes">Save changes</button>
      <button id="pre" style="white-space:pre">Save&#10;changes</button>
      <button id="symbol" aria-label="×">×</button>
      <button id="guid" aria-label="Open 3f2504e0-4f89-11d3-9a0c-0305e82c3301">Open</button>
      <button id="mismatch" aria-label="Remove">Delete</button>
      <input id="btn-mismatch" type="button" value="Delete" aria-label="Remove">
      <label for="email">Email</label>
      <input id="email" aria-label="Contact address">
      <input id="empty-btn" type="button" value="   ">
      <input id="bare-btn" type="button">
      <div id="long" role="button" tabindex="0" aria-label="A very long button name that exceeds forty characters with a hex id 9fceb02">A very long button name that exceeds forty characters</div>
    `);
    const found = findAccessibleNameIssues();
    expect(found.map((i) => i.element.split(" ")[0])).toEqual([
      "button#empty",
      "button#spaces",
      "button#multiline",
      "button#pre",
      "button#symbol",
      "button#guid",
      "button#mismatch",
      "input#btn-mismatch",
      "input#email",
      "input#empty-btn",
      "input#bare-btn",
      "div#long",
    ]);
    expect(found[0]!.detail).toContain("is empty");
    expect(found[2]!.detail).toContain("breaks the line");
    expect(found[3]!.detail).toContain("breaks the line");
    expect(found[4]!.detail).toContain("holds no letter or number");
    expect(found[5]!.detail).toContain("holds a GUID");
    expect(found[6]!.detail).toContain('leaves out "Delete"');
    expect(found[7]!.detail).toContain('leaves out "Delete"');
    expect(found[8]!.detail).toContain('leaves out "Email"');
    expect(found[9]!.detail).toContain("is empty");
    expect(found[10]!.detail).toContain("is empty");
    expect(found[11]!.element).toContain("…");
    expect(found[11]!.detail).toContain("holds a hex id");
  });

  it("checks meaningful pictures and skips decorative or unrendered ones", () => {
    const px = "data:image/gif;base64,R0lGODlhAQABAAAAACw=";
    mount(`
      <img id="good" src="${px}" width="20" height="20" alt="A friendly cat">
      <img id="decor" src="${px}" width="20" height="20" alt="">
      <img id="pres" src="${px}" width="20" height="20" role="presentation">
      <img id="none" src="${px}" width="20" height="20" role="none">
      <img id="zero" src="${px}" width="0" height="0">
      <img id="no-alt" src="${px}" width="20" height="20">
      <img id="blank-alt" src="${px}" width="20" height="20" alt="   ">
      <img id="decor-bad-aria" src="${px}" width="20" height="20" alt="" aria-label="×">
      <span id="lbl-pic" hidden>👍</span>
      <img id="decor-bad-by" src="${px}" width="20" height="20" alt="" aria-labelledby="lbl-pic">
      <svg id="svg-ok" role="img" width="20" height="20"><desc>Ignored</desc><title>Chart of sales</title></svg>
      <svg id="svg-empty" role="img" width="20" height="20"><rect width="20" height="20"></rect></svg>
      <div id="role-img" role="img" style="width:20px;height:20px"></div>
      <img id="img-btn" role="button" tabindex="0" src="${px}" width="20" height="20" alt="Play video">
    `);
    const found = findAccessibleNameIssues();
    expect(found.map((i) => i.element.split(" ")[0])).toEqual([
      "img#no-alt",
      "img#blank-alt",
      "img#decor-bad-aria",
      "img#decor-bad-by",
      "svg#svg-empty",
      "div#role-img",
    ]);
    expect(found[0]!.detail).toContain("picture's accessible name is empty");
    expect(found[2]!.detail).toContain("holds no letter or number");
    expect(found[3]!.detail).toContain("holds no letter or number");
  });

  it("computes names from aria-labelledby, labels, defaults, content, placeholders and titles", () => {
    const px = "data:image/gif;base64,R0lGODlhAQABAAAAACw=";
    mount(`
      <span id="part-a" hidden>Edit</span>
      <span id="part-b" aria-label="profile"></span>
      <span id="part-empty">   </span>
      <button id="by" class="a b c d" aria-labelledby="part-a part-a missing part-empty part-b">Edit profile</button>
      <label for="inp-a">First</label>
      <label for="inp-a">   </label>
      <label for="inp-a">Name</label>
      <input id="inp-a">
      <label>Wrapped <input id="inp-wrap" value="ignored"><select aria-label="Unit"><option>ignored</option></select></label>
      <input id="sub" type="submit">
      <input id="rst" type="reset">
      <input id="val-btn" type="button" value="Apply">
      <input id="img-in-ok" type="image" src="${px}" alt="Go" width="20" height="20">
      <input id="img-in-bad" type="image" src="${px}" width="20" height="20">
      <input id="ph" placeholder="Search items">
      <textarea id="ta" placeholder="   " title="Notes"></textarea>
      <div id="tb" role="textbox" tabindex="0" contenteditable="true" placeholder="Write reply">Typed value ignored</div>
      <div id="tb-empty" role="textbox" tabindex="0" contenteditable="true">Typed value ignored</div>
      <a id="lnk" href="#x"><b>Re</b>move<br><span>item</span><!-- comment --></a>
      <button id="with-img"><img src="${px}" width="16" height="16" alt="Close"><img src="${px}" width="16" height="16" alt=""><img src="${px}" width="16" height="16" aria-hidden="true"><img src="${px}" width="16" height="16" role="presentation"><script>1</script><style></style></button>
      <button id="with-svg"><svg width="16" height="16" aria-label="Star"></svg><svg width="16" height="16"><title>Mark</title></svg><svg width="16" height="16" aria-hidden="true"></svg></button>
      <button id="with-inner-aria"><span aria-label="Inner name">x</span><span hidden>Gone</span><span style="display:none">None</span><span style="visibility:hidden">Vis</span><span style="visibility:collapse">Col</span><div>Block</div></button>
      <details open><summary>More details</summary><button id="inside-open">Open action</button></details>
      <details><summary>Closed details</summary><button id="inside-closed"></button></details>
    `);
    const found = findAccessibleNameIssues();
    expect(found.map((i) => i.element.split(" ")[0])).toEqual(["input#img-in-bad", "div#tb-empty"]);
    const collected = collectAccessibleNames();
    const byId = (prefix: string) => collected.find((c) => c.element.startsWith(prefix))!;
    expect(byId("button#by.a.b.c").name).toBe("Edit profile");
    expect(byId("input#inp-a").name).toBe("First Name");
    expect(byId("input#inp-wrap").name).toBe("Wrapped");
    expect(byId("input#sub").name).toBe("Submit");
    expect(byId("input#rst").name).toBe("Reset");
    expect(byId("input#val-btn").name).toBe("Apply");
    expect(byId("input#ph").name).toBe("Search items");
    expect(byId("textarea#ta").name).toBe("Notes");
    expect(byId("div#tb").name).toBe("Write reply");
    expect(byId("a#lnk").name).toBe("Remove item");
    expect(byId("button#with-img").name).toBe("Close");
    expect(byId("button#with-svg").name).toBe("Star Mark");
    expect(byId("button#with-inner-aria").name).toBe("Inner name Block");
  });

  it("ignores sr-only, hidden, svg and kbd content when reading visible label words", () => {
    mount(`
      <button id="sr-clip-path" aria-label="Close"><span style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)">Close dialog</span><svg width="16" height="16"><text>X</text></svg></button>
      <button id="sr-clip" aria-label="Search all"><span style="position:absolute;clip:rect(0px,0px,0px,0px)">Find</span><kbd>⌘K</kbd><span>Search</span><br><span>all</span></button>
      <button id="sr-overflow" aria-label="Help"><span style="display:inline-block;width:1px;height:1px;overflow:hidden">Hidden</span><span style="display:inline-block;width:1px;height:1px;overflow:clip">Clipped</span><span style="opacity:0">Ghost</span><span hidden>Attr</span><span style="display:none">Disp</span><span style="visibility:hidden">Vis</span><span style="visibility:collapse">Col</span>Help</button>
      <label for="f-sr" style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)">Hidden label</label>
      <input id="f-sr" aria-label="Custom name">
      <label for="f-empty">   </label>
      <input id="f-empty" aria-label="Filter">
      <button id="btn-empty-vis" aria-label="Save"><span style="opacity:0">Save</span></button>
      <input id="btn-no-val" type="button" aria-label="Action">
    `);
    expect(findAccessibleNameIssues()).toEqual([]);
  });

  it("skips hidden, aria-hidden, inert, focus-guard, non-focusable presentation and allowed elements", () => {
    mount(`
      <button hidden></button>
      <div inert><button></button></div>
      <button aria-hidden="true"></button>
      <button data-base-ui-focus-guard></button>
      <button style="display:none"></button>
      <div style="display:none"><button></button></div>
      <button style="visibility:hidden"></button>
      <button style="visibility:collapse"></button>
      <button role="presentation" tabindex="-1"></button>
      <button role="none" tabindex="-1"></button>
      <div data-ouro-allow="accessible-name" data-ouro-allow-why="demonstrates raw icon"><button aria-label="×">×</button></div>
      <div data-ouro-allow="all" data-ouro-allow-why="demo sandbox"><button></button></div>
      <button id="no-why" data-ouro-allow="accessible-name" data-ouro-allow-why="  " aria-label="×">×</button>
      <button id="missing-why" data-ouro-allow="accessible-name" aria-label="×">×</button>
    `);
    const found = findAccessibleNameIssues();
    expect(found.map((i) => i.element.split(" ")[0])).toEqual(["button#no-why", "button#missing-why"]);
  });

  it("scopes visible labels for aria-labelledby inside native labels and self-reordering buttons, while still catching mismatches", () => {
    const px = "data:image/gif;base64,R0lGODlhAQABAAAAACw=";
    mount(`
      <label>
        <input id="card-ok" type="radio" aria-labelledby="card-title" aria-describedby="card-desc">
        <span id="card-title">Dawn</span>
        <span id="card-desc">Soft and warm</span>
      </label>
      <label id="file-lbl" for="file-ok">Recipe photo</label>
      <label>Drag a file here <input id="file-ok" type="file" aria-labelledby="file-lbl"></label>
      <label>
        <span id="card-bad-sr" style="position:absolute;width:1px;height:1px;overflow:hidden">Secret</span>
        <span>Visible</span>
        <input id="card-bad-hidden" type="radio" aria-labelledby="card-bad-sr">
      </label>
      <label>
        <span id="card-bad-aria" aria-label="Wrong">Dawn</span>
        <input id="card-bad-override" type="radio" aria-labelledby="card-bad-aria">
      </label>
      <button id="row-sr" aria-labelledby="row-c row-a">
        <span id="row-a"><svg width="16" height="16"><text>LT</text></svg></span>
        <span id="row-c">The whole crew <span style="position:absolute;width:1px;height:1px;overflow:hidden">, group chat</span> Four aboard<br><kbd>K</kbd><script>1</script><style></style><!-- c --><span hidden>Gone</span></span>
      </button>
      <button id="row-img" aria-labelledby="row-ic row-ia">
        <span id="row-ia"><svg width="16" height="16"></svg></span>
        <span id="row-ic">
          <span aria-hidden="true">Launch <span>team</span> <img src="${px}" width="12" height="12" alt="Rocket"></span>
          <span style="position:absolute;width:1px;height:1px;overflow:hidden">Launch team 🚀</span>
          <span>Fernwood <img src="${px}" width="12" height="12" alt="Fern"></span>
          <span>9:41</span>
        </span>
      </button>
      <button id="row-drop" aria-labelledby="row-d1"><span id="row-d1">Save</span><span>draft</span><span>more</span></button>
      <button id="row-swap" aria-labelledby="row-s2 row-s1"><span id="row-s1">Send</span><span id="row-s2">message</span></button>
      <button id="row-hidden-bad" aria-labelledby="row-hb">
        <span id="row-hb"><span aria-hidden="true">Cancel</span><span style="position:absolute;width:1px;height:1px;overflow:hidden">Save</span></span>
      </button>
      <button id="row-inner-bad" aria-labelledby="row-ib">
        <span id="row-ib"><span aria-label="Close">Save</span></span>
      </button>
    `);
    const found = findAccessibleNameIssues();
    expect(found.map((i) => i.element.split(" ")[0])).toEqual([
      "input#card-bad-hidden",
      "input#card-bad-override",
      "button#row-drop",
      "button#row-swap",
      "button#row-hidden-bad",
      "button#row-inner-bad",
    ]);
  });

  it("judges collected entries directly through judgeAccessibleNames", () => {
    expect(judgeAccessibleNames([{ ref: "an1", element: 'button "Save"', kind: "control", name: "Save", visible: "Save" }])).toEqual([]);
    expect(judgeAccessibleNames([{ ref: "an2", element: "button", kind: "control", name: "" }])[0]?.rule).toBe("accessible-name");
  });
});

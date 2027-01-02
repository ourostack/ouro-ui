import { createElement } from "react";
import { expectTypeOf } from "vitest";
import { DrawingPad, type DrawingPadDrawing, type DrawingPadProps } from "@/registry/ouro/components/ouro/drawing-pad/drawing-pad";

expectTypeOf<{ label: "Draw a reaction" }>().toExtend<DrawingPadProps>();
expectTypeOf<{
  label: "Draw a reaction";
  paper: "#f4e6d0";
  undoLabel: "Undo";
  doneLabel: "Send";
  busy: true;
  fill: true;
  defaultDrawing: { lines: []; pen: "#71421d" };
  onDone: (picture: string) => Promise<void>;
}>().toExtend<DrawingPadProps>();
expectTypeOf<{ paper: "#f4e6d0" }>().not.toExtend<DrawingPadProps>();
// What the pad gives is what it takes back.
expectTypeOf<Parameters<NonNullable<DrawingPadProps["onDrawingChange"]>>[0]>().toExtend<DrawingPadDrawing>();

// @ts-expect-error label names the pad.
createElement(DrawingPad, {});
// @ts-expect-error onSave is a hint: pass onDone.
createElement(DrawingPad, { label: "Draw a reaction", onSave: () => {} });
// @ts-expect-error onChange is a hint: pass onDrawingChange.
createElement(DrawingPad, { label: "Draw a reaction", onChange: () => {} });

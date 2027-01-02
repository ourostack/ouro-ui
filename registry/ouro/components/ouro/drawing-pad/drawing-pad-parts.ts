"use client";

import { useSyncExternalStore } from "react";
import type { DrawingLine, DrawingPoint } from "@/registry/ouro/components/ouro/drawing-pad/drawing-pad";

export { drawingPicture, inkBox, paintLine, paintLines, useDrawingWords, wordsFor };
export type { DrawingWords, InkBox, PenName };

/** @internal */
type PenName = "brown" | "black" | "white" | "red" | "yellow" | "green" | "blue";

/** What the pad says that an app doesn't give it, in one language. @internal */
interface DrawingWords extends Record<PenName, string> {
  /** The language's tag, for `lang`. */
  lang: string;
  /** How many lines are on the paper. */
  lines: (count: number) => string;
  /** Said as Done starts to wait. */
  loading: string;
}

const counted = (none: string, one: string, many: string) => (count: number) => (count === 0 ? none : count === 1 ? `1 ${one}` : `${count} ${many}`);

const english: DrawingWords = {
  lang: "en",
  lines: counted("No lines", "line", "lines"),
  loading: "Loading",
  brown: "Brown", black: "Black", white: "White", red: "Red", yellow: "Yellow", green: "Green", blue: "Blue",
};

const languages: Record<string, DrawingWords> = {
  en: english,
  fr: {
    lang: "fr",
    lines: counted("Aucun trait", "trait", "traits"),
    loading: "Chargement",
    brown: "Marron", black: "Noir", white: "Blanc", red: "Rouge", yellow: "Jaune", green: "Vert", blue: "Bleu",
  },
  es: {
    lang: "es",
    lines: counted("Ninguna línea", "línea", "líneas"),
    loading: "Cargando",
    brown: "Marrón", black: "Negro", white: "Blanco", red: "Rojo", yellow: "Amarillo", green: "Verde", blue: "Azul",
  },
  de: {
    lang: "de",
    lines: counted("Keine Linien", "Linie", "Linien"),
    loading: "Wird geladen",
    brown: "Braun", black: "Schwarz", white: "Weiß", red: "Rot", yellow: "Gelb", green: "Grün", blue: "Blau",
  },
  it: {
    lang: "it",
    lines: counted("Nessuna linea", "linea", "linee"),
    loading: "Caricamento",
    brown: "Marrone", black: "Nero", white: "Bianco", red: "Rosso", yellow: "Giallo", green: "Verde", blue: "Blu",
  },
  pt: {
    lang: "pt",
    lines: counted("Nenhuma linha", "linha", "linhas"),
    loading: "Carregando",
    brown: "Marrom", black: "Preto", white: "Branco", red: "Vermelho", yellow: "Amarelo", green: "Verde", blue: "Azul",
  },
  nl: {
    lang: "nl",
    lines: counted("Geen lijnen", "lijn", "lijnen"),
    loading: "Laden",
    brown: "Bruin", black: "Zwart", white: "Wit", red: "Rood", yellow: "Geel", green: "Groen", blue: "Blauw",
  },
  ja: {
    lang: "ja",
    lines: (count) => (count === 0 ? "線なし" : `線${count}本`),
    loading: "読み込み中",
    brown: "茶", black: "黒", white: "白", red: "赤", yellow: "黄", green: "緑", blue: "青",
  },
  ko: {
    lang: "ko",
    lines: (count) => (count === 0 ? "선 없음" : `선 ${count}개`),
    loading: "로드 중",
    brown: "갈색", black: "검은색", white: "흰색", red: "빨간색", yellow: "노란색", green: "초록색", blue: "파란색",
  },
  "zh-Hans": {
    lang: "zh-Hans",
    lines: (count) => (count === 0 ? "没有线条" : `${count} 条线`),
    loading: "正在加载",
    brown: "棕色", black: "黑色", white: "白色", red: "红色", yellow: "黄色", green: "绿色", blue: "蓝色",
  },
  "zh-Hant": {
    lang: "zh-Hant",
    lines: (count) => (count === 0 ? "沒有線條" : `${count} 條線`),
    loading: "正在載入",
    brown: "棕色", black: "黑色", white: "白色", red: "紅色", yellow: "黃色", green: "綠色", blue: "藍色",
  },
};

/** The pad's words in a person's first language that it has, or else in English. @internal */
function wordsFor(tags: readonly string[]): DrawingWords {
  for (const tag of tags) {
    const language = tag.toLowerCase().split("-")[0]!;
    const words = languages[language === "zh" ? (/-(hant|tw|hk|mo)\b/i.test(tag) ? "zh-Hant" : "zh-Hans") : language];
    if (words) return words;
  }
  return english;
}

const subscribe = (changed: () => void) => {
  window.addEventListener("languagechange", changed);
  return () => window.removeEventListener("languagechange", changed);
};

/** The pad's words in the person's language. They are English on the server and while hydrating, which can't know it. @internal */
function useDrawingWords(): DrawingWords {
  return useSyncExternalStore(subscribe, () => wordsFor(navigator.languages), () => english);
}

/** The part of the paper the ink covers, as shares of its side. @internal */
interface InkBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Half a line's width: a line is a twentieth of the paper's side. */
const RADIUS = 1 / 40;
/** The picture's side, in pixels. */
const PICTURE = 192;
/** What share of the paper's side the picture shows at the closest, so a dot stays a dot. */
const LEAST = 1 / 4;
/** How many points stand for a line's round end. */
const ROUND = 32;

/** Draws a line, or its points from `from` on, in shares of the paper's side. @internal */
function paintLine(context: CanvasRenderingContext2D, line: DrawingLine, from = 0): void {
  const [start, ...rest] = line.points.slice(from);
  if (!start) return;
  context.beginPath();
  if (rest.length === 0) {
    context.fillStyle = line.color;
    context.arc(start.x, start.y, RADIUS, 0, 2 * Math.PI);
    context.fill();
    return;
  }
  context.strokeStyle = line.color;
  context.lineWidth = 2 * RADIUS;
  context.lineCap = "round";
  context.lineJoin = "round";
  context.moveTo(start.x, start.y);
  for (const { x, y } of rest) context.lineTo(x, y);
  context.stroke();
}

/** Clears a square canvas and draws the lines on it. @internal */
function paintLines(canvas: HTMLCanvasElement, lines: readonly DrawingLine[]): void {
  const context = canvas.getContext("2d")!;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.setTransform(canvas.width, 0, 0, canvas.width, 0, 0);
  for (const line of lines) paintLine(context, line);
}

/** The outline of the ink between `a` and `b`, with its round ends. */
function outline(a: DrawingPoint, b: DrawingPoint): DrawingPoint[] {
  const along = Math.atan2(b.y - a.y, b.x - a.x);
  const points: DrawingPoint[] = [];
  for (const [end, turn] of [[a, Math.PI / 2], [b, -Math.PI / 2]] as const) {
    for (let step = 0; step <= ROUND; step++) {
      const angle = along + turn + (Math.PI * step) / ROUND;
      points.push({ x: end.x + RADIUS * Math.cos(angle), y: end.y + RADIUS * Math.sin(angle) });
    }
  }
  return points;
}

/** The part of a convex shape on the paper: the paper's edges cut it in turn (Sutherland–Hodgman). */
function onPaper(shape: DrawingPoint[]): DrawingPoint[] {
  let points = shape;
  for (const axis of ["x", "y"] as const) {
    for (const edge of [0, 1] as const) {
      const inside = (point: DrawingPoint) => (edge === 0 ? point[axis] >= 0 : point[axis] <= 1);
      const kept: DrawingPoint[] = [];
      points.forEach((point, index) => {
        const before = points.at(index - 1)!;
        if (inside(point) !== inside(before)) {
          const share = (edge - before[axis]) / (point[axis] - before[axis]);
          kept.push({ x: before.x + share * (point.x - before.x), y: before.y + share * (point.y - before.y) });
        }
        if (inside(point)) kept.push(point);
      });
      points = kept;
    }
  }
  return points;
}

/** The box round the ink that is on the paper, with the lines' full width and round ends. Undefined for blank paper. @internal */
function inkBox(lines: readonly DrawingLine[]): InkBox | undefined {
  let box: InkBox | undefined;
  const add = (left: number, top: number, right: number, bottom: number) => {
    box = box
      ? { left: Math.min(box.left, left), top: Math.min(box.top, top), right: Math.max(box.right, right), bottom: Math.max(box.bottom, bottom) }
      : { left, top, right, bottom };
  };
  for (const { points } of lines) {
    points.forEach((b, index) => {
      const a = points[index - 1] ?? b;
      const left = Math.min(a.x, b.x) - RADIUS;
      const top = Math.min(a.y, b.y) - RADIUS;
      const right = Math.max(a.x, b.x) + RADIUS;
      const bottom = Math.max(a.y, b.y) + RADIUS;
      if (left >= 0 && top >= 0 && right <= 1 && bottom <= 1) add(left, top, right, bottom);
      // Over an edge, the ink that is left can be narrower than the paper's share of its box.
      else for (const { x, y } of onPaper(outline(a, b))) add(x, y, x, y);
    });
  }
  return box;
}

/**
 * What was drawn, as a `data:image/png;base64,` address: 192 by 192 pixels with a clear background,
 * the ink in the middle and scaled to touch two opposite edges. Ink whose longer side is less than a
 * quarter of the paper's is scaled as if it were a quarter.
 * @claim "192 by 192 pixels with a clear background" registry/ouro/components/ouro/drawing-pad/drawing-pad.test.tsx verify:testExists(registry/ouro/components/ouro/drawing-pad/drawing-pad.test.tsx::DrawingPad picture > is 192 by 192 with a clear background and the pen's own color)
 * @internal
 */
function drawingPicture(lines: readonly DrawingLine[]): string {
  const canvas = document.createElement("canvas");
  canvas.width = PICTURE;
  canvas.height = PICTURE;
  const box = inkBox(lines);
  if (box) {
    const context = canvas.getContext("2d")!;
    const scale = PICTURE / Math.max(box.right - box.left, box.bottom - box.top, LEAST);
    context.translate(PICTURE / 2, PICTURE / 2);
    context.scale(scale, scale);
    context.translate(-(box.left + box.right) / 2, -(box.top + box.bottom) / 2);
    context.beginPath();
    context.rect(0, 0, 1, 1);
    context.clip();
    for (const line of lines) paintLine(context, line);
  }
  return canvas.toDataURL("image/png");
}

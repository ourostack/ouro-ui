export { syncThemeColor };

const MANAGED_SELECTOR = 'meta[name="theme-color"][data-ouro-theme-color]';
const ALL_SELECTOR = 'meta[name="theme-color"]';
const HEX_PATTERN = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const RGB_PATTERN = /^rgba?\(([^)]+)\)$/i;

function hexChannel(value: number): string {
  return Math.min(255, Math.round(value)).toString(16).padStart(2, "0");
}

function parseSrgb(raw: string): string | null {
  const hex = HEX_PATTERN.exec(raw);
  if (hex) {
    const digits = hex[1]!.toLowerCase();
    return `#${digits.length === 3 ? digits[0]! + digits[0]! + digits[1]! + digits[1]! + digits[2]! + digits[2]! : digits}`;
  }
  const rgb = RGB_PATTERN.exec(raw);
  if (rgb) {
    const parts = rgb[1]!.split(",").map(Number);
    if ((parts.length !== 3 && parts.length !== 4) || parts.some((n) => !Number.isFinite(n))) return null;
    if (parts.length === 4 && parts[3] === 0) return null;
    return `#${hexChannel(parts[0]!)}${hexChannel(parts[1]!)}${hexChannel(parts[2]!)}`;
  }
  return null;
}

function paintToHex(raw: string): string | null {
  let context: CanvasRenderingContext2D | null;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    context = canvas.getContext("2d");
  } catch {
    return null;
  }
  if (!context) return null;
  context.fillStyle = "rgba(0, 0, 0, 0)";
  context.fillStyle = raw;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
  if (!a) return null;
  return `#${hexChannel(r!)}${hexChannel(g!)}${hexChannel(b!)}`;
}

function normalizeColor(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  return parseSrgb(value) ?? paintToHex(value);
}

function readBackground(): string | null {
  const token = getComputedStyle(document.documentElement).getPropertyValue("--background").trim();
  if (token) {
    const direct = parseSrgb(token);
    if (direct) return direct;
    const probe = document.createElement("span");
    probe.style.backgroundColor = "var(--background)";
    document.head.append(probe);
    const computed = getComputedStyle(probe).backgroundColor;
    probe.remove();
    const resolved = normalizeColor(computed);
    if (resolved) return resolved;
  }
  return document.body ? normalizeColor(getComputedStyle(document.body).backgroundColor) : null;
}

/**
 * Syncs `<meta name="theme-color" data-ouro-theme-color>` to the active `--background` color
 * (falling back to `<body>`'s background when `--background` is unset) and disables static
 * `theme-color` metas so browser chrome matches the active scheme and theme preset.
 *
 * Returns the applied `#rrggbb` color, or `null` on the server or when no opaque background
 * resolves.
 *
 * @claim "Returns the applied `#rrggbb` color" registry/ouro/lib/ouro/theme-color.test.ts verify:testExists(registry/ouro/lib/ouro/theme-color.test.ts::syncThemeColor > returns null without crashing or removing static metas when no opaque background resolves)
 */
function syncThemeColor(): string | null {
  /* istanbul ignore if @preserve -- server only */
  // Stryker disable next-line ConditionalExpression,StringLiteral: browser tests always have a document; the guard is for server rendering
  if (typeof document === "undefined") return null;
  if (!document.head || typeof getComputedStyle !== "function") return null;
  const color = readBackground();
  if (!color) return null;
  const head = document.head;
  let managed = head.querySelector<HTMLMetaElement>(MANAGED_SELECTOR);
  if (!managed) {
    managed = document.createElement("meta");
    managed.name = "theme-color";
    managed.setAttribute("data-ouro-theme-color", "");
    head.append(managed);
  }
  for (const existing of head.querySelectorAll<HTMLMetaElement>(ALL_SELECTOR)) {
    if (existing !== managed) existing.setAttribute("media", "not all");
  }
  managed.content = color;
  return color;
}

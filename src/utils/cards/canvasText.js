const { registerFont } = require("canvas");
const { existsSync } = require("node:fs");
const { drawPixelText, fitPixelText } = require("./pixelText");

const FONT_FAMILY = "Meowz Sans";
const FONT_CANDIDATES = [
  { path: "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf", weight: "normal" },
  { path: "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf", weight: "bold" },
  { path: "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", weight: "normal" },
  { path: "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", weight: "bold" },
  { path: "/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf", weight: "normal" },
  { path: "/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf", weight: "bold" },
];

function registerCardFonts() {
  let registered = false;
  const seenWeights = new Set();

  for (const candidate of FONT_CANDIDATES) {
    if (seenWeights.has(candidate.weight) || !existsSync(candidate.path)) continue;
    try {
      registerFont(candidate.path, { family: FONT_FAMILY, weight: candidate.weight });
      seenWeights.add(candidate.weight);
      registered = true;
    } catch {
      // The pixel fallback below keeps cards readable even if font registration fails.
    }
  }

  return registered;
}

const HAS_REGISTERED_FONT = registerCardFonts();
const FONT_STACK = HAS_REGISTERED_FONT
  ? `"${FONT_FAMILY}"`
  : '"DejaVu Sans", "Liberation Sans", Arial, sans-serif';

function cleanProfileText(value, fallback = "Unknown") {
  const normalized = String(value || fallback)
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  return normalized || fallback;
}

function pixelFallbackText(value, fallback = "UNKNOWN") {
  const normalized = cleanProfileText(value, fallback)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, "")
    .trim();
  return normalized || fallback;
}

function canvasWeight(weight) {
  return Number(weight) >= 700 ? "bold" : "normal";
}

function fitCanvasFont(ctx, value, maxWidth, startSize, minSize = 24, weight = 800) {
  const text = cleanProfileText(value);
  let size = startSize;
  const resolvedWeight = canvasWeight(weight);
  while (size > minSize) {
    ctx.font = `${resolvedWeight} ${size}px ${FONT_STACK}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 2;
  }
  ctx.font = `${resolvedWeight} ${size}px ${FONT_STACK}`;
  return Math.min(size, size * maxWidth / Math.max(1, ctx.measureText(text).width));
}

function drawCenteredText(ctx, value, x, y, maxWidth, startSize, options = {}) {
  const text = cleanProfileText(value);
  const weight = Number(options.weight || 800);
  const color = options.color || "#ffffff";
  const alpha = Number(options.alpha ?? 1);

  if (!HAS_REGISTERED_FONT) {
    const fallback = pixelFallbackText(text);
    const pixelSize = fitPixelText(
      fallback,
      maxWidth,
      Math.max(3, Math.round(startSize / 8)),
      Math.max(2, Math.round(Number(options.minSize || 24) / 10))
    );
    drawPixelText(ctx, fallback, x, y - (7 * pixelSize) / 2, pixelSize, color, "center", alpha);
    return pixelSize * 7;
  }

  const size = fitCanvasFont(ctx, text, maxWidth, startSize, Number(options.minSize || 24), weight);
  ctx.save();
  ctx.font = `${canvasWeight(weight)} ${size}px ${FONT_STACK}`;
  ctx.fillStyle = color;
  ctx.globalAlpha = alpha;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y);
  ctx.restore();
  return size;
}

module.exports = { cleanProfileText, drawCenteredText };

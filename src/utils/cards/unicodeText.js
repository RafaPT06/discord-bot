const { imageFromUrl } = require("./cardBase");
const { normalizeText, measurePixelText, drawPixelText } = require("./pixelText");

const TWEMOJI_BASE_URL = "https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72";
const emojiImageCache = new Map();
const MAX_EMOJI_CACHE = 256;
const emojiPattern = /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u;

function splitGraphemes(value) {
  const text = String(value || "");
  if (typeof Intl?.Segmenter === "function") {
    const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    return Array.from(segmenter.segment(text), (entry) => entry.segment);
  }
  return Array.from(text);
}

function isEmojiGrapheme(value) {
  return emojiPattern.test(String(value || ""));
}

function splitPixelEmojiRuns(value) {
  const runs = [];
  let textRun = "";

  for (const grapheme of splitGraphemes(value)) {
    if (isEmojiGrapheme(grapheme)) {
      if (textRun) runs.push({ type: "text", value: textRun });
      runs.push({ type: "emoji", value: grapheme });
      textRun = "";
    } else {
      textRun += grapheme;
    }
  }

  if (textRun) runs.push({ type: "text", value: textRun });
  return runs.filter(run => run.type === "emoji" || /[A-Z0-9#/:._\-!?%()@' >]/i.test(run.value.trim().normalize("NFD")));
}

function emojiAssetName(value) {
  return Array.from(String(value || ""))
    .map((char) => char.codePointAt(0))
    .filter((codePoint) => codePoint !== 0xfe0f)
    .map((codePoint) => codePoint.toString(16))
    .join("-");
}

async function getEmojiImage(value) {
  const asset = emojiAssetName(value);
  if (!asset) return null;
  if (!emojiImageCache.has(asset)) {
    if (emojiImageCache.size >= MAX_EMOJI_CACHE) emojiImageCache.delete(emojiImageCache.keys().next().value);
    const promise = imageFromUrl(`${TWEMOJI_BASE_URL}/${asset}.png`).catch(() => {
      if (emojiImageCache.get(asset) === promise) emojiImageCache.delete(asset);
      return null;
    });
    emojiImageCache.set(asset, promise);
  }
  return emojiImageCache.get(asset);
}

function normalizedRun(value) {
  return normalizeText(String(value || " "));
}

function measurePixelEmojiText(value, size) {
  const runs = splitPixelEmojiRuns(value);
  let width = 0;

  for (const run of runs) {
    if (run.type === "emoji") {
      width += 7 * size;
    } else {
      width += measurePixelText(normalizedRun(run.value), size);
    }
    width += size;
  }

  return Math.max(0, width - (runs.length ? size : 0));
}

function fitPixelEmojiText(value, maxWidth, startSize, minSize = 3) {
  let size = startSize;
  while (size > minSize && measurePixelEmojiText(value, size) > maxWidth) {
    size -= 1;
  }
  return Math.min(size, maxWidth / Math.max(1, measurePixelEmojiText(value, 1)));
}

function layoutPixelEmojiText(value, maxWidth, startSize, minSize = 3, maxLines = 1) {
  const text = String(value || "UNKNOWN");
  let size = Math.max(startSize, minSize);
  while (size > minSize && measurePixelEmojiText(text, size) > maxWidth) {
    size = Math.max(minSize, size - 1);
  }
  if (measurePixelEmojiText(text, size) <= maxWidth) return { size, lines: [text] };
  const remaining = splitGraphemes(text);
  const lines = [];
  for (let i = 0; i < maxLines && remaining.length; i++) {
    let line = "";
    while (remaining.length && measurePixelEmojiText(line + remaining[0], size) <= maxWidth) {
      line += remaining.shift();
    }
    if (i === maxLines - 1 && remaining.length) {
      const suffix = "...";
      const parts = splitGraphemes(line);
      while (parts.length && measurePixelEmojiText(parts.join("") + suffix, size) > maxWidth) parts.pop();
      line = measurePixelEmojiText(suffix, size) <= maxWidth ? parts.join("") + suffix : "";
    }
    lines.push(line);
  }
  return { size, lines };
}

async function drawPixelEmojiText(ctx, value, x, y, options = {}) {
  const {
    maxWidth = Number.POSITIVE_INFINITY,
    startSize = 5,
    minSize = 3,
    color = "#ffffff",
    align = "left",
    alpha = 1,
    maxLines = 1,
    adaptive = false,
  } = options;

  const text = String(value || "UNKNOWN");
  if (adaptive) {
    const layout = layoutPixelEmojiText(text, maxWidth, startSize, minSize, maxLines);
    const results = [];
    for (const [index, line] of layout.lines.entries()) {
      if (!line) continue;
      results.push(await drawPixelEmojiText(ctx, line, x, y + index * 8 * layout.size, {
        maxWidth, startSize: layout.size, minSize: layout.size, color, align, alpha,
      }));
    }
    return { width: Math.max(0, ...results.map(result => result.width)), size: layout.size, lines: layout.lines };
  }
  const size = fitPixelEmojiText(text, maxWidth, startSize, minSize);
  const runs = splitPixelEmojiRuns(text);
  const width = measurePixelEmojiText(text, size);
  let cursor = x;

  if (align === "center") cursor -= width / 2;
  if (align === "right") cursor -= width;

  const images = await Promise.all(runs.map(run => run.type === "emoji" ? getEmojiImage(run.value) : null));
  for (const [index, run] of runs.entries()) {
    if (run.type === "emoji") {
      const image = images[index];
      const emojiSize = 7 * size;
      if (image) {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.drawImage(image, cursor, y, emojiSize, emojiSize);
        ctx.restore();
      } else {
        // Missing remote assets must not turn display names into question marks.
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = color;
        ctx.font = `${emojiSize}px "Noto Color Emoji", "DejaVu Sans", sans-serif`;
        ctx.textBaseline = "top";
        ctx.fillText(run.value, cursor, y, emojiSize);
        ctx.restore();
      }
      cursor += emojiSize + size;
    } else {
      const normalized = normalizedRun(run.value);
      drawPixelText(ctx, normalized, cursor, y, size, color, "left", alpha);
      cursor += measurePixelText(normalized, size) + size;
    }
  }

  return { width, size };
}

module.exports = {
  splitGraphemes,
  layoutPixelEmojiText,
  measurePixelEmojiText,
  fitPixelEmojiText,
  drawPixelEmojiText,
};

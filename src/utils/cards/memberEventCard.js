const { createCanvas, registerFont } = require("canvas");
const { existsSync } = require("node:fs");
const {
  drawCardBackground, roundRect, drawCardAvatar,
} = require("./cardBase");
const { drawPixelText, fitPixelText } = require("./pixelText");
const { BRAND_COLORS, colorHex } = require("../brandColors");
const { readableAccent } = require("./accentContrast");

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

function renderMemberEventTemplate(_messageTemplate, {
  type = "welcome",
  displayName,
  username,
  memberNumber,
} = {}) {
  const isGoodbye = String(type).toLowerCase() === "goodbye";
  const safeName = cleanProfileText(displayName || username || "Unknown");
  return {
    nameText: safeName,
    memberText: memberNumber
      ? `MEMBER #${memberNumber}`
      : (isGoodbye ? "THANKS FOR BEING HERE" : "WELCOME TO THE SERVER"),
  };
}

async function createMemberEventCardBuffer({
  type = "welcome",
  username,
  displayName,
  avatarUrl,
  memberNumber,
  guildName,
  accentColor = BRAND_COLORS.primary,
  backgroundUrl,
  showMember = true,
  showAvatar = true,
}) {
  const width = 1200;
  const height = 560;
  const isGoodbye = String(type).toLowerCase() === "goodbye";
  const eventAccent = colorHex(accentColor ?? BRAND_COLORS.primary);
  const rgb = [1, 3, 5].map(offset => parseInt(eventAccent.slice(offset, offset + 2), 16)).join(",");
  const brandRgba = alpha => `rgba(${rgb},${alpha})`;
  const safeGuildName = cleanProfileText(guildName, "THE SERVER");
  const { nameText, memberText } = renderMemberEventTemplate(null, {
    type,
    displayName,
    username,
    memberNumber,
  });

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");

  await drawCardBackground(ctx, { backgroundUrl, accent: eventAccent, width, height, overlay: 0.66 });
  roundRect(ctx, 54, 44, width - 108, height - 88, 30);
  ctx.fillStyle = "rgba(8,8,8,0.76)";
  ctx.fill();
  ctx.strokeStyle = brandRgba(0.16);
  ctx.lineWidth = 2;
  ctx.stroke();

  const avatarSize = showAvatar === false ? 0 : 178;
  const avatarY = 82;

  if (showAvatar !== false) {
    const avatarX = (width - avatarSize) / 2;
    await drawCardAvatar(ctx, { avatarUrl, x: avatarX, y: avatarY, size: avatarSize, label: nameText });
    ctx.save();
    ctx.beginPath();
    ctx.arc(width / 2, avatarY + avatarSize / 2, avatarSize / 2 + 9, 0, Math.PI * 2);
    ctx.strokeStyle = brandRgba(0.96);
    ctx.lineWidth = 6;
    ctx.shadowColor = brandRgba(0.34);
    ctx.shadowBlur = 16;
    ctx.stroke();
    ctx.restore();
  }

  const nameY = showAvatar === false ? 255 : 330;

  if (isGoodbye) {
    drawCenteredText(ctx, `GOODBYE ${nameText}`, width / 2, nameY, 900, 64, {
      minSize: 30,
      weight: 800,
    });
    drawCenteredText(ctx, `FROM ${safeGuildName}`, width / 2, nameY + 62, 820, 30, {
      minSize: 20,
      weight: 700,
      alpha: 0.92,
      color: readableAccent(eventAccent),
    });
  } else {
    drawCenteredText(ctx, `WELCOME ${nameText}`, width / 2, nameY, 900, 64, {
      minSize: 30,
      weight: 800,
    });
    drawCenteredText(ctx, `TO ${safeGuildName}`, width / 2, nameY + 62, 820, 30, {
      minSize: 20,
      weight: 700,
      alpha: 0.92,
      color: readableAccent(eventAccent),
    });
  }

  return canvas.toBuffer("image/png");
}

module.exports = { createMemberEventCardBuffer, renderMemberEventTemplate };

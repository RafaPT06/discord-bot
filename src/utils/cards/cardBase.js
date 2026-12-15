const { loadImage, createCanvas } = require("canvas");
const { drawPixelText } = require("./pixelText");

const WIDTH = 1200;
const HEIGHT = 420;

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function hexFromColor(color) {
  const n = color == null || !Number.isFinite(Number(color)) ? 0xa0a0a0 : Number(color);
  return `#${n.toString(16).padStart(6, "0").slice(-6)}`;
}

function shortNumber(n) {
  const num = Number(n || 0);

  if (num >= 1000000000) return `${(num / 1000000000).toFixed(1)}B`;
  if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M`;
  if (num >= 1000) return `${(num / 1000).toFixed(1)}K`;

  return num.toString();
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);

  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function imageUrlCandidates(value) {
  const raw = String(value || "").trim();
  if (!raw) return [];

  const candidates = new Set([raw]);
  try {
    const parsed = new URL(raw);
    if (parsed.pathname.toLowerCase().endsWith(".gif")) {
      const staticUrl = new URL(parsed);
      staticUrl.pathname = staticUrl.pathname.replace(/\.gif$/i, ".png");
      candidates.add(staticUrl.toString());
    }
    if (parsed.hostname === "cdn.discordapp.com") {
      const mediaUrl = new URL(parsed);
      mediaUrl.hostname = "media.discordapp.net";
      candidates.add(mediaUrl.toString());
    }
  } catch {
    // The loadImage fallback below will report the invalid URL.
  }

  return [...candidates];
}

async function fetchImage(candidate) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(candidate, {
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 MeowzDiscordBot/1.0",
        Accept: "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
      },
    });
    if (!res.ok) throw new Error(`Failed to fetch image: ${res.status}`);
    const type = String(res.headers.get("content-type") || "").toLowerCase();
    if (type && !type.startsWith("image/")) throw new Error(`Unexpected image content type: ${type}`);
    return loadImage(Buffer.from(await res.arrayBuffer()));
  } finally {
    clearTimeout(timeout);
  }
}

async function imageFromUrl(url) {
  const candidates = imageUrlCandidates(url);
  if (!candidates.length) throw new Error("Missing image URL");

  let lastError = null;
  for (const candidate of candidates) {
    try {
      return await fetchImage(candidate);
    } catch (err) {
      lastError = err;
    }
  }

  try {
    return await loadImage(candidates[0]);
  } catch (err) {
    throw lastError || err;
  }
}

function drawDefaultBackground(ctx, accent, width = WIDTH, height = HEIGHT, seed = null) {
  const gradient = ctx.createLinearGradient(0, 0, width, height);

  gradient.addColorStop(0, "#080808");
  gradient.addColorStop(0.55, "#1c1c1c");
  gradient.addColorStop(1, "#080808");

  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  const glow = ctx.createRadialGradient(width * 0.8, 0, 0, width * 0.8, 0, width * 0.7);
  glow.addColorStop(0, accent + "18");
  glow.addColorStop(1, accent + "00");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);
}

function drawAccentShapes(ctx, accent, width = WIDTH, height = HEIGHT) {
  const wave = ctx.createLinearGradient(0, height, width, 0);
  wave.addColorStop(0, accent);
  wave.addColorStop(0.55, '#303030');
  wave.addColorStop(1, accent);
  ctx.fillStyle = wave;

  ctx.beginPath();
  ctx.moveTo(0, height);
  ctx.lineTo(0, Math.min(255, height * 0.55));
  ctx.bezierCurveTo(90, 250, 130, 335, 210, 330);
  ctx.bezierCurveTo(340, 320, 345, 405, 500, height);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(width, 0);
  ctx.lineTo(width, 90);
  ctx.bezierCurveTo(width - 80, 105, width - 115, 35, width - 165, 0);
  ctx.closePath();
  ctx.fill();
}

function drawAvatarFallback(ctx, x, y, size, label = "?") {
  ctx.save();

  ctx.beginPath();
  ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  ctx.closePath();

  ctx.fillStyle = "#111111";
  ctx.fill();

  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.lineWidth = 8;
  ctx.stroke();

  const initial = String(label || "?")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]/g, "")
    .charAt(0)
    .toUpperCase() || "?";
  const pixelSize = Math.max(7, Math.round(size / 20));
  drawPixelText(ctx, initial, x + size / 2, y + size / 2 - (7 * pixelSize) / 2, pixelSize, "#ffffff", "center");

  ctx.restore();
}

function drawCircularImage(ctx, img, x, y, size) {
  ctx.save();

  ctx.beginPath();
  ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();

  ctx.drawImage(img, x, y, size, size);

  ctx.restore();

  ctx.save();

  ctx.beginPath();
  ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = 8;
  ctx.stroke();

  ctx.restore();
}

function drawProgressBar(ctx, x, y, w, h, percent, accent) {
  const safePercent = clamp(Number(percent) || 0, 0, 100);

  roundRect(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = "rgba(120,120,120,0.70)";
  ctx.fill();

  const filled = clamp(w * (safePercent / 100), 0, w);

  if (filled > 0) {
    roundRect(ctx, x, y, filled, h, h / 2);
    ctx.fillStyle = accent;
    ctx.fill();
  }
}

async function drawCardBackground(ctx, { backgroundUrl, accent, width = WIDTH, height = HEIGHT, overlay = 0.62, shapes = true, fallback = drawDefaultBackground }) {
  let loaded = false;
  if (backgroundUrl) {
    try {
      const bg = await imageFromUrl(backgroundUrl);
      const scale = Math.max(width / bg.width, height / bg.height);
      const sw = bg.width * scale;
      const sh = bg.height * scale;
      ctx.drawImage(bg, (width - sw) / 2, (height - sh) / 2, sw, sh);
      ctx.fillStyle = `rgba(0,0,0,${overlay})`;
      ctx.fillRect(0, 0, width, height);
      loaded = true;
    } catch {}
  }
  if (!loaded) fallback(ctx, accent, width, height);
  if (shapes) drawAccentShapes(ctx, accent, width, height);
}

async function drawCardAvatar(ctx, { avatarUrl, x, y, size, label, fallback = drawAvatarFallback }) {
  try {
    const avatar = await imageFromUrl(avatarUrl);
    drawCircularImage(ctx, avatar, x, y, size);
  } catch {
    fallback(ctx, x, y, size, label);
  }
}

function createCardSurface(width, height) {
  const canvas = createCanvas(width, height);
  return { canvas, ctx: canvas.getContext("2d") };
}

module.exports = { createCardSurface, drawCardBackground, drawCardAvatar, WIDTH, HEIGHT, clamp, hexFromColor, shortNumber, roundRect, imageFromUrl, drawDefaultBackground, drawAccentShapes, drawAvatarFallback, drawCircularImage, drawProgressBar };

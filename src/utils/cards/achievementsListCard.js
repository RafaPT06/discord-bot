const { createCanvas } = require("canvas");
const {
  hexFromColor,
  drawCardBackground, roundRect, drawCardAvatar,
} = require("./cardBase");
const { drawPixelText, fitPixelText } = require("./pixelText");
const { drawPixelEmojiText } = require("./unicodeText");
const { BRAND_COLORS, colorHex } = require("../brandColors");
const { readableAccent } = require("./accentContrast");

async function createAchievementsListCardBuffer({
  username,
  displayName,
  avatarUrl,
  achievements = [],
  accentColor = 0xa0a0a0,
  backgroundUrl,
}) {
  const width = 1200;
  const height = 650;
  const accent = colorHex(accentColor ?? BRAND_COLORS.achievement);
  const safeName = String(displayName || username || "Unknown");
  const list = Array.isArray(achievements) ? achievements.slice(0, 8) : [];

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");

  await drawCardBackground(ctx, { backgroundUrl, accent, width: width, height: height, overlay: 0.66 });

  roundRect(ctx, 40, 55, width - 80, height - 110, 18);
  ctx.fillStyle = "rgba(0,0,0,0.50)";
  ctx.fill();

  await drawCardAvatar(ctx, { avatarUrl, x: 90, y: 105, size: 170, label: safeName });

  await drawPixelEmojiText(ctx, safeName, 175, 305, { maxWidth: 260, startSize: 5, minSize: 3, align: "center" });
  drawPixelText(ctx, `${list.length} UNLOCKED`, 175, 355, 4, readableAccent(accent), "center");

  drawPixelText(ctx, "ACHIEVEMENTS", 705, 105, 7, "#ffffff", "center");
  drawPixelText(ctx, "UNLOCKED ONLY", 705, 160, 4, "#ffffff", "center", 0.65);

  if (!list.length) {
    drawPixelText(ctx, "NO ACHIEVEMENTS YET", 705, 340, 6, "#ffffff", "center", 0.75);
    drawPixelText(ctx, "KEEP CHATTING TO UNLOCK SOME", 705, 400, 4, "#ffffff", "center", 0.45);
    return canvas.toBuffer("image/png");
  }

  for (let i = 0; i < list.length; i += 1) {
    const a = list[i];
    const y = 220 + i * 48;
    const name = String(a.name || "Achievement");
    const desc = String(a.description || "Unlocked");

    if (i > 0) {
      ctx.fillStyle = "rgba(255,255,255,0.06)";
      ctx.fillRect(370, y - 15, 680, 1);
    }

    drawPixelText(ctx, "#", 395, y, 4, readableAccent(accent), "left");
    drawPixelText(ctx, name, 440, y, fitPixelText(name, 300, 4, 3), "#ffffff", "left");
    drawPixelText(ctx, desc, 1040, y, fitPixelText(desc, 350, 3, 2), "#ffffff", "right", 0.60);
  }

  return canvas.toBuffer("image/png");
}

module.exports = { createAchievementsListCardBuffer };

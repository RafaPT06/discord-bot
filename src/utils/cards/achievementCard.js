const { createCanvas } = require("canvas");
const { drawCardBackground, roundRect, drawCardAvatar } = require("./cardBase");
const { BRAND_COLORS, colorHex } = require("../brandColors");
const { readableAccent } = require("./accentContrast");
const { drawPixelText, fitPixelText } = require("./pixelText");
const { drawPixelEmojiText } = require("./unicodeText");

async function createAchievementCardBuffer({ username, displayName, avatarUrl, achievementName, description, accentColor = 0xa0a0a0, backgroundUrl }) {
  const width = 1200;
  const height = 520;
  const accent = colorHex(accentColor ?? BRAND_COLORS.achievement);
  const safeName = String(displayName || username || "Unknown");
  const safeAchievement = String(achievementName || "Achievement");
  const safeDescription = String(description || "Unlocked");

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");

  await drawCardBackground(ctx, { backgroundUrl, accent, width: width, height: height, overlay: 0.68 });
  roundRect(ctx, 50, 55, width - 100, height - 110, 20);
  ctx.fillStyle = "rgba(0,0,0,0.50)";
  ctx.fill();

  await drawCardAvatar(ctx, { avatarUrl, x: 95, y: 155, size: 185, label: safeName });

  drawPixelText(ctx, "ACHIEVEMENT", 645, 115, 6, "#ffffff", "center", 0.85);
  drawPixelText(ctx, "UNLOCKED", 645, 165, 6, readableAccent(accent), "center", 1);

  const achSize = fitPixelText(safeAchievement, 650, 7, 4);
  drawPixelText(ctx, safeAchievement, 645, 245, achSize, "#ffffff", "center");

  const descSize = fitPixelText(safeDescription, 700, 5, 3);
  drawPixelText(ctx, safeDescription, 645, 325, descSize, "#ffffff", "center", 0.75);

  await drawPixelEmojiText(ctx, safeName, 187, 385, { maxWidth: 260, startSize: 4, minSize: 3, align: "center", alpha: 0.9 });

  return canvas.toBuffer("image/png");
}

module.exports = { createAchievementCardBuffer };

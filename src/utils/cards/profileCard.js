const { createCardSurface, shortNumber, drawCardBackground, roundRect, drawCardAvatar, drawProgressBar } = require("./cardBase");
const { BRAND_COLORS, colorHex } = require("../brandColors");
const { readableAccent } = require("./accentContrast");
const { drawPixelText, fitPixelText } = require("./pixelText");
const { drawPixelEmojiText } = require("./unicodeText");

async function createProfileCardBuffer({
  username,
  displayName,
  discriminator,
  avatarUrl,
  rank,
  level,
  currentXp,
  neededXp,
  totalXp,
  commandCount = 0,
  messageCount = 0,
  achievementsUnlocked = 0,
  achievementsTotal = 0,
  prestige = 0,
  joinedAt,
  createdAt,
  accentColor = 0xa0a0a0,
  backgroundUrl,
}) {
  const PROFILE_WIDTH = 1200;
  const PROFILE_HEIGHT = 650;
  const accent = colorHex(accentColor ?? BRAND_COLORS.primary);
  const accentLight = colorHex(accentColor ?? BRAND_COLORS.primaryLight);

  const safeName = String(displayName || username || "Unknown");
  const safeRank = rank || "-";
  const safeLevel = Number(level || 0);
  const safeCurrentXp = Number(currentXp || 0);
  const safeNeededXp = Math.max(1, Number(neededXp || 1));
  const safeTotalXp = Number(totalXp || 0);
  const safeCommandCount = Number(commandCount || 0);
  const safeMessageCount = Number(messageCount || 0);
  const safeAchievementsUnlocked = Number(achievementsUnlocked || 0);
  const safeAchievementsTotal = Number(achievementsTotal || 0);
  const safePrestige = Number(prestige || 0);
  const percent = Math.floor((safeCurrentXp / safeNeededXp) * 100);

  const joinedText = joinedAt ? new Date(joinedAt).toISOString().slice(0, 10) : "UNKNOWN";
  const createdText = createdAt ? new Date(createdAt).toISOString().slice(0, 10) : "UNKNOWN";

  const { canvas, ctx } = createCardSurface(PROFILE_WIDTH, PROFILE_HEIGHT);

  await drawCardBackground(ctx, { backgroundUrl, accent, width: PROFILE_WIDTH, height: PROFILE_HEIGHT, overlay: 0.64 });

  roundRect(ctx, 40, 55, PROFILE_WIDTH - 80, PROFILE_HEIGHT - 110, 18);
  ctx.fillStyle = "rgba(0,0,0,0.50)";
  ctx.fill();

  roundRect(ctx, 90, 95, 300, 470, 18);
  ctx.fillStyle = "rgba(255,255,255,0.07)";
  ctx.fill();

  await drawCardAvatar(ctx, { avatarUrl, x: 145, y: 145, size: 190, label: safeName });

  drawPixelText(ctx, "PROFILE", 240, 390, 5, readableAccent(accent), "center");

  await drawPixelEmojiText(ctx, safeName, 240, 440, { adaptive: true, maxLines: 2, maxWidth: 240, startSize: 5, minSize: 3, align: "center" });

  if (discriminator && discriminator !== "0") {
    drawPixelText(ctx, `#${discriminator}`, 240, 495, 3, "#ffffff", "center", 0.45);
  }

  drawPixelText(ctx, "USER PROFILE", 450, 115, 6, "#ffffff", "left", 0.95);

  await drawPixelEmojiText(ctx, safeName, 450, 175, { adaptive: true, maxLines: 2, maxWidth: 610, startSize: 7, minSize: 4, align: "left" });

  const stats = [
    ["RANK", "#" + safeRank], ["LEVEL", String(safeLevel)], ["COMMANDS", shortNumber(safeCommandCount)],
    ["MESSAGES", shortNumber(safeMessageCount)], ["ACHIEVEMENTS", safeAchievementsUnlocked + "/" + safeAchievementsTotal], ["PRESTIGE", String(safePrestige)],
  ];
  stats.forEach(([label, value], i) => {
    const x = 550 + (i % 3) * 220;
    const y = 245 + Math.floor(i / 3) * 57;
    drawPixelText(ctx, label, x, y, 2, "#ffffff", "center", 0.65);
    drawPixelText(ctx, value, x, y + 20, fitPixelText(value, 190, 4, 2), "#ffffff", "center");
  });

  drawPixelText(ctx, `${shortNumber(safeCurrentXp)}/${shortNumber(safeNeededXp)} XP`, 1085, 365, 4, "#ffffff", "right");
  drawProgressBar(ctx, 450, 402, 635, 40, percent, readableAccent(accentLight));

  drawPixelText(ctx, `TOTAL: ${shortNumber(safeTotalXp)} XP`, 768, 475, 4, "#ffffff", "center", 0.92);

  roundRect(ctx, 450, 515, 300, 68, 12);
  ctx.fillStyle = "rgba(255,255,255,0.08)";
  ctx.fill();
  drawPixelText(ctx, "JOINED", 600, 530, 3, "#ffffff", "center", 0.55);
  drawPixelText(ctx, joinedText, 600, 553, 3, "#ffffff", "center");

  roundRect(ctx, 790, 515, 300, 68, 12);
  ctx.fillStyle = "rgba(255,255,255,0.08)";
  ctx.fill();
  drawPixelText(ctx, "CREATED", 940, 530, 3, "#ffffff", "center", 0.55);
  drawPixelText(ctx, createdText, 940, 553, 3, "#ffffff", "center");

  return canvas.toBuffer("image/png");
}

module.exports = { createProfileCardBuffer };

const { createCanvas } = require("canvas");
const { shortNumber, imageFromUrl, drawDefaultBackground, drawAccentShapes, roundRect, drawCircularImage, drawAvatarFallback, drawProgressBar } = require("./cardBase");
const { BRAND_COLORS, colorHex } = require("../brandColors");
const { readableAccent } = require("./accentContrast");
const { drawPixelText, fitPixelText } = require("./pixelText");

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

  const canvas = createCanvas(PROFILE_WIDTH, PROFILE_HEIGHT);
  const ctx = canvas.getContext("2d");

  if (backgroundUrl) {
    try {
      const bg = await imageFromUrl(backgroundUrl);
      const scale = Math.max(PROFILE_WIDTH / bg.width, PROFILE_HEIGHT / bg.height);
      const sw = bg.width * scale;
      const sh = bg.height * scale;
      ctx.drawImage(bg, (PROFILE_WIDTH - sw) / 2, (PROFILE_HEIGHT - sh) / 2, sw, sh);
      ctx.fillStyle = "rgba(0,0,0,0.64)";
      ctx.fillRect(0, 0, PROFILE_WIDTH, PROFILE_HEIGHT);
    } catch {
      drawDefaultBackground(ctx, accent, PROFILE_WIDTH, PROFILE_HEIGHT);
    }
  } else {
    drawDefaultBackground(ctx, accent, PROFILE_WIDTH, PROFILE_HEIGHT);
  }

  drawAccentShapes(ctx, accent, PROFILE_WIDTH, PROFILE_HEIGHT);

  roundRect(ctx, 40, 55, PROFILE_WIDTH - 80, PROFILE_HEIGHT - 110, 18);
  ctx.fillStyle = "rgba(0,0,0,0.50)";
  ctx.fill();

  roundRect(ctx, 90, 95, 300, 470, 18);
  ctx.fillStyle = "rgba(255,255,255,0.07)";
  ctx.fill();

  try {
    const avatar = await imageFromUrl(avatarUrl);
    drawCircularImage(ctx, avatar, 145, 145, 190);
  } catch {
    drawAvatarFallback(ctx, 145, 145, 190);
  }

  drawPixelText(ctx, "PROFILE", 240, 390, 5, readableAccent(accent), "center");

  const leftNameSize = fitPixelText(safeName, 240, 5, 3);
  drawPixelText(ctx, safeName, 240, 440, leftNameSize, "#ffffff", "center");

  if (discriminator && discriminator !== "0") {
    drawPixelText(ctx, `#${discriminator}`, 240, 480, 3, "#ffffff", "center", 0.45);
  }

  drawPixelText(ctx, "USER PROFILE", 450, 115, 6, "#ffffff", "left", 0.95);

  const mainNameSize = fitPixelText(safeName, 610, 7, 4);
  drawPixelText(ctx, safeName, 450, 175, mainNameSize, "#ffffff", "left");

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

const { createCanvas } = require("canvas");
const { WIDTH, HEIGHT, shortNumber, drawCardBackground, roundRect, drawCardAvatar, drawProgressBar } = require("./cardBase");
const { BRAND_COLORS, colorHex } = require("../brandColors");
const { readableAccent } = require("./accentContrast");
const { drawPixelText, fitPixelText } = require("./pixelText");
const { drawPixelEmojiText } = require("./unicodeText");

async function createLevelCardBuffer({
  username,
  displayName,
  discriminator,
  avatarUrl,
  rank,
  level,
  previousLevel,
  currentXp,
  neededXp,
  totalXp,
  accentColor = 0xa0a0a0,
  backgroundUrl,
  title,
}) {
  const accent = colorHex(accentColor ?? BRAND_COLORS.leveling);
  const accentLight = colorHex(accentColor ?? BRAND_COLORS.primaryLight);

  const safeName = String(displayName || username || "Unknown");
  const safeRank = rank || "-";
  const safeLevel = Number(level || 0);
  const safeCurrentXp = Number(currentXp || 0);
  const safeNeededXp = Math.max(1, Number(neededXp || 1));
  const safeTotalXp = Number(totalXp || 0);
  const percent = Math.floor((safeCurrentXp / safeNeededXp) * 100);
  const isLevelUpCard = Boolean(title);

  const canvas = createCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext("2d");

  await drawCardBackground(ctx, { backgroundUrl, accent, width: WIDTH, height: HEIGHT, overlay: 0.62 });

  roundRect(ctx, 40, 45, WIDTH - 80, HEIGHT - 90, 18);
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.fill();

  await drawCardAvatar(ctx, { avatarUrl, x: 110, y: 92, size: 190, label: safeName });

  if (isLevelUpCard) {
    drawPixelText(ctx, "LEVEL UP!", 365, 95, 5, readableAccent(accentLight), "left");
  }

  const renderedName = await drawPixelEmojiText(ctx, safeName, 365, 145, {
    maxWidth: discriminator && discriminator !== "0" ? 590 : 720,
    startSize: 6,
    minSize: 4,
    align: "left",
  });

  if (discriminator && discriminator !== "0") {
    drawPixelText(ctx, `#${discriminator}`, 365 + renderedName.width + 14, 151, 4, "#ffffff", "left", 0.4);
  }

  if (isLevelUpCard) {
    const oldLevel = Number(previousLevel ?? Math.max(0, safeLevel - 1));
    const transitionText = `${oldLevel} > ${safeLevel}`;
    const transitionSize = fitPixelText(transitionText, 300, 4, 3);

    drawPixelText(ctx, "LEVEL", 895, 90, 4, "#ffffff", "right", 0.75);
    drawPixelText(
      ctx,
      transitionText,
      1120,
      90,
      transitionSize,
      "#ffffff",
      "right"
    );
  } else {
    drawPixelText(ctx, "RANK", 800, 90, 4, "#ffffff", "right", 0.75);
    drawPixelText(ctx, `#${safeRank}`, 870, 90, 4, "#ffffff", "right");

    drawPixelText(ctx, "LEVEL", 1050, 90, 4, "#ffffff", "right", 0.75);
    drawPixelText(
      ctx,
      String(safeLevel).padStart(2, "0"),
      1120,
      90,
      4,
      "#ffffff",
      "right"
    );
  }

  drawPixelText(
    ctx,
    `${shortNumber(safeCurrentXp)}/${shortNumber(safeNeededXp)} XP`,
    1060,
    205,
    5,
    "#ffffff",
    "right"
  );

  drawProgressBar(ctx, 365, 250, 720, 54, percent, readableAccent(accentLight));

  drawPixelText(
    ctx,
    `TOTAL: ${shortNumber(safeTotalXp)} XP`,
    725,
    330,
    4,
    "#ffffff",
    "center"
  );

  return canvas.toBuffer("image/png");
}

module.exports = { createLevelCardBuffer };

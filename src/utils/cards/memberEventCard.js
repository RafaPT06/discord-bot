const { createCardSurface, drawCardBackground, roundRect, drawCardAvatar, } = require("./cardBase");
const { BRAND_COLORS, colorHex } = require("../brandColors");
const { readableAccent } = require("./accentContrast");

const { cleanProfileText, drawCenteredText } = require("./canvasText");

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

  const { canvas, ctx } = createCardSurface(width, height);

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

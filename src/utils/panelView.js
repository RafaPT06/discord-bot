const { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder } = require("discord.js");
const { buildPanelEmbed } = require("./panelPages");
const { PAGE_INFO, ACTIONS, SELECT_PREFIX } = require("./panelAccess");

function actionButton(id, page, userId, label, style = ButtonStyle.Secondary) {
  return new ButtonBuilder().setCustomId(`panelact:${id}:${page}:${userId}`).setLabel(label).setStyle(style);
}

function buildComponents(page, interaction, access) {
  const menu = new StringSelectMenuBuilder()
    .setCustomId(SELECT_PREFIX + interaction.user.id)
    .setPlaceholder("Choose a panel page")
    .addOptions(access.pages.map(value => ({
      label: PAGE_INFO[value].label, description: PAGE_INFO[value].description,
      value, default: value === page,
    })));
  const controls = new ActionRowBuilder().addComponents(
    actionButton("refresh", page, interaction.user.id, "Refresh"),
    new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel("Dashboard")
      .setURL("https://meowz.up.railway.app/dashboard"),
  );
  for (const [id, action] of Object.entries(ACTIONS)) {
    if (action.page !== page || !access.actions.has(id)) continue;
    const style = action.confirmation && id !== "setup_wizard" ? ButtonStyle.Danger : ButtonStyle.Secondary;
    controls.addComponents(actionButton(id, page, interaction.user.id, action.label, style));
  }
  return [new ActionRowBuilder().addComponents(menu), controls];
}

async function buildPanelPayload(interaction, client, access, requested = "overview") {
  const page = access.pages.includes(requested) ? requested : "overview";
  const embed = await buildPanelEmbed(client, interaction.guildId, page, { owner: access.owner });
  return { content: null, embeds: [embed], components: buildComponents(page, interaction, access), allowedMentions: { parse: [] } };
}

module.exports = { buildPanelPayload, buildComponents };

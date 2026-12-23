const { SELECT_PREFIX, STALE, DENIED, isPrivatePanel, getPanelAccess } = require("../utils/panelAccess");
const { buildPanelPayload } = require("../utils/panelView");

async function handlePanelSelect(interaction, client) {
  const id = interaction.customId;
  if (!id.startsWith(SELECT_PREFIX) || !isPrivatePanel(interaction, id.slice(SELECT_PREFIX.length))) {
    return interaction.reply({ content: STALE, ephemeral: true });
  }
  await interaction.deferUpdate();
  try {
    const access = await getPanelAccess(interaction);
    const page = interaction.values?.[0];
    if (!access || !access.pages.includes(page)) {
      return interaction.editReply({ content: DENIED, embeds: [], components: [] });
    }
    return interaction.editReply(await buildPanelPayload(interaction, client, access, page));
  } catch (err) {
    console.error("panel select error:", err);
    return interaction.editReply({ content: "The panel could not be loaded. Please try /panel again.", embeds: [], components: [] });
  }
}
module.exports = { handlePanelSelect };

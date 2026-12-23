const { SlashCommandBuilder } = require("discord.js");
const { getPanelAccess, DENIED } = require("../utils/panelAccess");
const { buildPanelPayload } = require("../utils/panelView");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("panel")
    .setDescription("Open the bot control panel."),
  async execute(interaction, client) {
    if (!interaction.guildId) return interaction.reply({ content: "Server only.", ephemeral: true });
    await interaction.deferReply({ ephemeral: true });
    try {
      const access = await getPanelAccess(interaction);
      if (!access) return interaction.editReply({ content: DENIED, embeds: [], components: [] });
      return interaction.editReply(await buildPanelPayload(interaction, client, access));
    } catch (err) {
      console.error("panel error:", err);
      return interaction.editReply({ content: "The panel could not be loaded. Please try /panel again.", embeds: [], components: [] });
    }
  },
};

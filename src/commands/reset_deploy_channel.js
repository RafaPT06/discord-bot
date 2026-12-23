const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const { canManageSettings } = require("../utils/perms");
const { setSystemDestination, SystemSettingsError } = require("../services/systemChannelSettings");

module.exports = {
  data: new SlashCommandBuilder().setName("reset_deploy_channel").setDescription("Reset deploy updates channel (Manage Server / Owner)."),
  async execute(interaction) {
    if (!interaction.guildId) return interaction.reply({ content: " Server only.", ephemeral: true });
    if (!canManageSettings(interaction)) return interaction.reply({ content: " Requires **Manage Server** (or Owner).", ephemeral: true });

    try { await setSystemDestination(interaction.guild, "deploy", null); }
    catch (err) {
      if (!(err instanceof SystemSettingsError)) throw err;
      return interaction.reply({ content: err.message, ephemeral: true });
    }
    const embed = new EmbedBuilder().setTitle("Deploy Updates").setDescription("Deploy channel reset.");
    return interaction.reply({ embeds: [embed], ephemeral: true });
  }
};

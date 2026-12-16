const { SlashCommandBuilder } = require("discord.js");
const { runBackupNow } = require("../services/backupScheduler");
const { isBackupOwner } = require("../services/backupPolicy");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("simulate_backup")
    .setDescription("Owner: trigger a backup post (uses configured backup channel)."),
  async execute(interaction, client) {
    await interaction.deferReply({ ephemeral: true }).catch(() => {});
    if (!isBackupOwner(interaction.user?.id)) {
      return interaction.editReply({ content: "Error: Owner only." }).catch(() => {});
    }
    try {
      await runBackupNow(client, interaction.guildId, "simulate");
      return interaction.editReply({ content: "Backup sent to the approved channel." }).catch(() => {});
    } catch (error) {
      return interaction.editReply({ content: error.statusCode ? error.message : "Could not send backup." }).catch(() => {});
    }
  },
};

const { SlashCommandBuilder, ChannelType, PermissionFlagsBits, EmbedBuilder } = require("discord.js");
const { setBackupChannel } = require("../services/backupScheduler");

const { isBackupOwner } = require("../services/backupPolicy");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("set_backup_channel")
    .setDescription("Set the channel where weekly DB backups will be posted.")
    .addChannelOption((o) =>
      o
        .setName("channel")
        .setDescription("Target channel")
        .setRequired(true)
        .addChannelTypes(ChannelType.GuildText),
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  async execute(interaction) {
    if (!isBackupOwner(interaction.user?.id)) return interaction.reply({ content: "Bot owner only.", ephemeral: true });
    const ch = interaction.options.getChannel("channel", true);
    const everyone = interaction.guild?.roles?.everyone;
    const perms = everyone && ch.permissionsFor(everyone);
    if (!perms || perms.has(PermissionFlagsBits.ViewChannel)) return interaction.reply({ content: "Choose an approved private text channel.", ephemeral: true });
    try { await setBackupChannel(interaction.guildId, ch.id); }
    catch (error) { return interaction.reply({ content: error.statusCode === 403 ? error.message : "Could not save backup settings.", ephemeral: true }); }

    const embed = new EmbedBuilder()
      .setTitle("Backup Channel")
      .setDescription(`Weekly backups will be posted in ${ch}.`);

    return interaction.reply({ embeds: [embed], ephemeral: true });
  },
};

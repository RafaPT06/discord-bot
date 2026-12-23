const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const { changeFeedLevel, SystemSettingsError } = require("../services/systemChannelSettings");
const { successEmbed, infoEmbed } = require("../utils/embeds");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("feed_level")
    .setDescription("Set feed verbosity level (1=Critical, 2=System, 3=Activity).")
    .addIntegerOption(o =>
      o.setName("level")
        .setDescription("1, 2, or 3")
        .setRequired(true)
        .addChoices(
          { name: "1 (Critical)", value: 1 },
          { name: "2 (System)", value: 2 },
          { name: "3 (Activity)", value: 3 },
        )
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  async execute(interaction) {
    const level = interaction.options.getInteger("level", true);
    try { await changeFeedLevel(interaction.guildId, level); }
    catch (err) {
      if (!(err instanceof SystemSettingsError)) throw err;
      return interaction.reply({ embeds: [infoEmbed("Feed Level", err.message)], ephemeral: true });
    }
    const embed = successEmbed("Feed Level", `Feed level set to **${level}**.`);
    return interaction.reply({ embeds: [embed], ephemeral: true });
  },
};

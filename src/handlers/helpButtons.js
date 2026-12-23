const { MessageFlags } = require("discord.js");
const { buildHelpPayload, OPEN_ID, SELECT_PREFIX } = require("../utils/helpPages");

async function handleHelpButton(interaction, client = interaction.client) {
  // Older public help buttons now open a private guide for the person clicking.
  if (![OPEN_ID, "help:fun", "help:admin", "help:owner"].includes(interaction.customId)) return;
  await interaction.deferReply({ ephemeral: true });
  return interaction.editReply(await buildHelpPayload(interaction, client));
}

async function handleHelpSelect(interaction, client = interaction.client) {
  const expectedId = SELECT_PREFIX + interaction.user.id;
  if (interaction.customId !== expectedId || !interaction.message?.flags?.has(MessageFlags.Ephemeral)) {
    return interaction.reply({ content: "Run /help to open your own private command guide.", ephemeral: true });
  }
  await interaction.deferUpdate();
  // Rebuild access on every selection, rather than trusting stale menu options.
  return interaction.editReply(await buildHelpPayload(interaction, client, interaction.values?.[0]));
}

module.exports = { handleHelpButton, handleHelpSelect };

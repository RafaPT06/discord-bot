const { STALE } = require("../utils/panelAccess");

// Retire the older public button-based panels, rather than editing them with
// potentially private server or bot-wide information.
async function handlePanelButton(interaction) {
  return interaction.reply({ content: STALE, ephemeral: true });
}
module.exports = { handlePanelButton };

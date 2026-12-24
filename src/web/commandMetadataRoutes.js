const { requireToken } = require('./apiAuth');
const { describeCommandAccess } = require('../services/commandPerms');

function optionToJson(option) {
  return {
    name: option.name,
    description: option.description || '',
    type: option.type,
    required: Boolean(option.required),
    choices: Array.isArray(option.choices) ? option.choices.map((choice) => ({ name: choice.name, value: choice.value })) : [],
    options: Array.isArray(option.options) ? option.options.map(optionToJson) : [],
  };
}

const categoryRules = [
  { category: 'AI', names: ['edit_image', 'edit_image_access'] },
  { category: 'Leveling', names: ['level', 'leaderboard', 'simulate_level_up', 'feed_level'] },
  { category: 'Profiles', names: ['profile', 'achievements', 'set_card_background', 'reset_card_background'] },
  { category: 'Roblox', prefixes: ['roblox_'], names: ['simulate_roblox', 'set_roblox_alert_channel', 'reset_roblox_alert_channel', 'show_roblox_alert_channel'] },
  { category: 'Fun', names: ['8ball', 'cat', 'compliment', 'crazy', 'fact', 'mimic', 'poll', 'quote', 'roast', 'trivia', 'would_you_rather', 'add_compliment', 'remove_compliment', 'list_compliments', 'add_roast', 'remove_roast', 'list_roasts'] },
  { category: 'Utility', names: ['help', 'ping', 'stats', 'todo_add', 'todo_done', 'todo_list', 'suggest'] },
  { category: 'Owner', names: ['maintenance', 'presence', 'set_bubble_status'] },
  { category: 'Admin', prefixes: ['set_', 'reset_', 'show_', 'perm_'], names: ['setup_channels', 'permissions_check', 'starboard', 'panel', 'deploy_test', 'simulate_backup', 'simulate_deploy', 'simulate_error', 'simulate_feed', 'simulate_goodbye', 'simulate_welcome', 'test_backup', 'test_error_alert'] },
];

function getCommandCategory(name) {
  for (const rule of categoryRules) {
    if (rule.names?.includes(name)) return rule.category;
    if (rule.prefixes?.some((prefix) => name.startsWith(prefix))) return rule.category;
  }
  return 'Other';
}

function getCommands(client) {
  return Array.from(client.commands?.values?.() || [])
    .map((command) => {
      const raw = typeof command.data?.toJSON === 'function'
        ? command.data.toJSON()
        : { name: command.data?.name, description: command.data?.description };

      const name = raw.name || command.data?.name;
      if (!name) return null;

      return {
        name,
        description: raw.description || 'No description provided.',
        category: command.category || getCommandCategory(name),
        ...describeCommandAccess(name, raw),
        dm: Boolean(raw.dm_permission),
        options: Array.isArray(raw.options) ? raw.options.map(optionToJson) : [],
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
}

function registerRoutes(app) {
  const client = app.locals.meowzClient;

  app.get('/api/commands', requireToken, (_req, res) => {
    const commands = getCommands(client);
    const categories = [...new Set(commands.map((command) => command.category))].sort();

    res.json({
      ok: true,
      botName: client.user?.username || 'Discord Bot',
      commands,
      categories,
      total: commands.length,
      updatedAt: new Date().toISOString(),
    });
  });
}

module.exports = { registerRoutes };

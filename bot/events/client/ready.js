const { ActivityType } = require('discord.js');
const logger = require('../../../shared/logger');
const birthdayService = require('../../modules/birthdayService');
const bumpService = require('../../modules/bumpService');
const stickyService = require('../../modules/stickyService');
const inviteService = require('../../modules/inviteService');
const whitelistService = require('../../../shared/whitelistService');
const autoDeleteService = require('../../../shared/autoDeleteService');
const serverTagService = require('../../modules/serverTagService');
const voiceStatusService = require('../../modules/voiceStatusService');

module.exports = {
  name: 'ready',
  once: true,
  async execute(client) {
    logger.success(`================================================`);
    logger.success(`  AURA BOT ONLINE: ${client.user.tag}`);
    logger.success(`  Guilds: ${client.guilds.cache.size} | Users: ${client.users.cache.size}`);
    logger.success(`  Default Prefix: +`);
    logger.success(`================================================`);

    // Set Discord Rich Presence
    client.user.setPresence({
      activities: [{
        name: `+help | Serving ${client.guilds.cache.size} servers`,
        type: ActivityType.Custom
      }],
      status: 'online'
    });

    // Initialize Background Schedulers & Caches
    try {
      await client.application?.fetch().catch(() => {});

      // Auto-sync global slash commands on startup so new commands appear in Discord automatically
      if (client.commands?.size > 0 && client.application?.commands) {
        const slashPayload = [];
        for (const cmd of client.commands.values()) {
          if (cmd.data && typeof cmd.data.toJSON === 'function') {
            slashPayload.push(cmd.data.toJSON());
          }
        }
        if (slashPayload.length > 0) {
          await client.application.commands.set(slashPayload)
            .then(() => logger.success(`Auto-synced ${slashPayload.length} global slash commands with Discord.`))
            .catch(err => logger.warn(`Global slash command auto-sync failed: ${err.message}`));
        }
      }

      await whitelistService.init();
      birthdayService.init(client);
      bumpService.init(client);
      await stickyService.loadCache();
      await inviteService.init(client);
      await autoDeleteService.init(client);

      // Start background services immediately without blocking on guild member chunking
      serverTagService.init(client);

      // Initialize Permanent Voice Channel Status Service
      await voiceStatusService.init(client);

      // Pre-fetch guild members in the background so startup stays fast & non-blocking
      Promise.allSettled(
        Array.from(client.guilds.cache.values()).map(g => g.members.fetch().catch(() => {}))
      ).then(() => {
        logger.info('Background guild member cache warm-up completed.');
      });

      logger.info('Background schedulers & caches initialized (Birthdays, Bump Reminders, Sticky Messages, Invites, Server Tag Roles, Voice Status).');
    } catch (err) {
      logger.error('Error starting background schedulers:', err.message);
    }
  }
};

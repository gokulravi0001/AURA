const { EmbedBuilder, PermissionsBitField } = require('discord.js');
const logger = require('../../../shared/logger');
const guildService = require('../../../shared/guildService');
const { COLORS } = require('../../../shared/constants');
const { isBotOwner, isOwnerOrAdmin } = require('../../../shared/permissionHelper');
const whitelistService = require('../../../shared/whitelistService');
const trustedService = require('../../../shared/trustedService');
const blacklistService = require('../../../shared/blacklistService');
const maintenanceService = require('../../../shared/maintenanceService');
const cooldownService = require('../../../shared/cooldownService');

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    try {
      // 0a. Blacklist Check
      const blacklistCheck = blacklistService.isBlacklisted(interaction.user.id, interaction.guildId);
      if (blacklistCheck.blacklisted) {
        return interaction.reply({
          content: `🚫 Your access to AURA has been restricted. (Reason: ${blacklistCheck.details?.reason || 'Policy Violation'})`,
          ephemeral: true
        });
      }

      // 0b. Maintenance Mode Check
      if (maintenanceService.isMaintenanceActive() && !isBotOwner(interaction.user.id, client)) {
        return interaction.reply({
          content: maintenanceService.getStatus().message,
          ephemeral: true
        });
      }

      // Fetch Guild Settings once for per-server checks
      const settings = interaction.guildId
        ? await guildService.getSettings(interaction.guildId)
        : null;

      // 0c. Per-Server Offline Mode Check
      if (settings?.botOffline) {
        const isOwnerControlCmd =
          interaction.isChatInputCommand() &&
          (interaction.commandName === 'online' || interaction.commandName === 'offline') &&
          isBotOwner(interaction.user.id, client);

        if (!isOwnerControlCmd) {
          return;
        }
      }

      // 1. Handle Slash Commands
      if (interaction.isChatInputCommand()) {
        const command = client.commands.get(interaction.commandName);
        if (!command) {
          return interaction.reply({
            content: '❌ This command does not exist or has been removed.',
            ephemeral: true
          });
        }

        // Module enabled check if command belongs to a specific module
        let sub = null;
        try { sub = interaction.options.getSubcommand(false); } catch (e) {}

        const isSetupSubcommand = ['setup', 'enable', 'config'].includes(sub);
        const isBotDev = isBotOwner(interaction.user.id, client);
        const isTrusted = trustedService.isTrusted(interaction.user.id, interaction.guildId, settings);
        const isWhitelisted = isTrusted || whitelistService.isWhitelisted(interaction.user.id, interaction.guildId, settings);
        const isAdmin = isOwnerOrAdmin(interaction.member || interaction.user, interaction.guild, client, settings);

        if (command.module && settings && settings.modules && settings.modules[command.module] === false && !isBotDev && !isWhitelisted) {
          if (isSetupSubcommand && isAdmin) {
            // Auto re-enable module when administrator configures or runs it
            settings.modules[command.module] = true;
            const Guild = require('../../../models/Guild');
            await Guild.updateOne(
              { guildId: interaction.guildId },
              { $set: { [`modules.${command.module}`]: true } },
              { upsert: true }
            ).catch(() => {});
          } else {
            return interaction.reply({
              embeds: [
                new EmbedBuilder()
                  .setColor(COLORS.ERROR)
                  .setTitle('⚠️ Module Disabled')
                  .setDescription(`The **${command.module}** module is currently disabled on this server.\nAn administrator can enable it using \`/modules enable feature:${command.module}\` or view the menu with \`/modules\`.`)
              ],
              ephemeral: true
            });
          }
        }

        // Permission check (Bypassed for Bot Developers / Owners & Whitelisted users)
        if (!isBotDev && !isWhitelisted && command.permissions && interaction.member) {
          const missing = [];
          for (const perm of command.permissions) {
            if (!interaction.member.permissions.has(perm)) {
              missing.push(perm);
            }
          }
          if (missing.length > 0 && !interaction.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
            return interaction.reply({
              content: `🚫 You lack the required permissions to use this command: \`${missing.join(', ')}\``,
              ephemeral: true
            });
          }
        }

        // Cooldown check (bypassed for owners & trusted members)
        const cd = cooldownService.checkCooldown({
          commandName: interaction.commandName,
          userId: interaction.user.id,
          guildId: interaction.guildId,
          durationSeconds: command.cooldown || 3,
          client,
          settings
        });
        if (cd) {
          return interaction.reply({
            content: `⏳ Please wait **${cd.remainingSeconds}s** before using \`/${interaction.commandName}\` again.`,
            ephemeral: true
          });
        }

        await command.execute(interaction, client, settings);
      }

      // 2. Handle Buttons
      else if (interaction.isButton()) {
        const customId = interaction.customId;

        // Leveling interactive hub buttons: btn_level_
        if (customId.startsWith('btn_level_')) {
          const levelingHub = require('../../modules/levelingHub');
          await levelingHub.handleButton(interaction, client);
          return;
        }

        // Birthday interactive hub buttons: btn_bday_
        if (customId.startsWith('btn_bday_')) {
          const birthdayHub = require('../../modules/birthdayHub');
          await birthdayHub.handleButton(interaction, client);
          return;
        }

        // Voice interactive hub buttons: btn_vchub_
        if (customId.startsWith('btn_vchub_')) {
          const voiceHub = require('../../modules/voiceHub');
          await voiceHub.handleButton(interaction, client);
          return;
        }

        // Ticket interactive hub buttons: btn_tickethub_
        if (customId.startsWith('btn_tickethub_')) {
          const ticketHub = require('../../modules/ticketHub');
          await ticketHub.handleButton(interaction, client);
          return;
        }

        // Moderation interactive hub buttons: btn_mod_
        if (customId.startsWith('btn_mod_')) {
          const moderationHub = require('../../modules/moderationHub');
          await moderationHub.handleButton(interaction, client);
          return;
        }

        // Server tools interactive hub buttons: btn_tools_
        if (customId.startsWith('btn_tools_')) {
          const serverToolsHub = require('../../modules/serverToolsHub');
          await serverToolsHub.handleButton(interaction, client);
          return;
        }

        // Games interactive hub buttons: btn_games_
        if (customId.startsWith('btn_games_')) {
          const gamesHub = require('../../modules/gamesHub');
          await gamesHub.handleButton(interaction, client);
          return;
        }

        // Help interactive menu buttons: btn_help_
        if (customId.startsWith('btn_help_')) {
          const helpCmd = require('../../commands/general/help');
          await helpCmd.handleButton(interaction, client);
          return;
        }

        // Temp Voice controls: vc_lock, vc_unlock, vc_hide, vc_show, vc_rename, vc_limit, vc_claim, vc_delete
        if (customId.startsWith('vc_')) {
          const voiceManager = require('../../modules/voiceManager');
          await voiceManager.handleButton(interaction, client);
          return;
        }

        // Ticket interactions: ticket_create, ticket_claim, ticket_close, ticket_delete, ticket_reopen
        if (customId.startsWith('ticket_')) {
          const ticketHandler = require('../../modules/ticketManager');
          await ticketHandler.handleButton(interaction, client);
          return;
        }

        // Game interactions: game_rps_, game_ttt_
        if (customId.startsWith('game_')) {
          const gamesManager = require('../../modules/gamesManager');
          await gamesManager.handleButton(interaction, client);
          return;
        }

        // Bump manual confirmation button: bump_confirm
        if (customId === 'bump_confirm') {
          const bumpService = require('../../modules/bumpService');
          await bumpService.handleConfirmButton(interaction, client);
          return;
        }

        // Emoji manager buttons: emoji_btn_all_, emoji_btn_selected_, emoji_btn_cancel_
        if (customId.startsWith('emoji_btn_')) {
          const emojiManager = require('../../modules/emojiManager');
          await emojiManager.handleButton(interaction, client);
          return;
        }

        // Module management buttons: btn_modules_enable_all, btn_modules_disable_all, btn_modules_refresh
        if (customId.startsWith('btn_modules_')) {
          if (!isOwnerOrAdmin(interaction.member || interaction.user, interaction.guild, client)) {
            return interaction.reply({ content: '🚫 Administrator permission required.', ephemeral: true });
          }

          const modulesCommand = require('../../commands/general/modules');
          const guildId = interaction.guildId;

          if (customId === 'btn_modules_enable_all') {
            const updateData = {};
            modulesCommand.MODULE_DEFINITIONS.forEach(m => { updateData[`modules.${m.key}`] = true; });
            const updated = await guildService.updateSettings(guildId, updateData);
            const panel = modulesCommand.buildModulesPanel(updated, interaction.guild);
            await interaction.update({ embeds: panel.embeds, components: panel.components });
            return;
          }

          if (customId === 'btn_modules_disable_all') {
            const updateData = {};
            modulesCommand.MODULE_DEFINITIONS.forEach(m => { updateData[`modules.${m.key}`] = false; });
            const updated = await guildService.updateSettings(guildId, updateData);
            const panel = modulesCommand.buildModulesPanel(updated, interaction.guild);
            await interaction.update({ embeds: panel.embeds, components: panel.components });
            return;
          }

          if (customId === 'btn_modules_refresh') {
            const current = await guildService.getSettings(guildId);
            const panel = modulesCommand.buildModulesPanel(current, interaction.guild);
            await interaction.update({ embeds: panel.embeds, components: panel.components });
            return;
          }
        }

        // OP Tag role picker buttons: optag_pick:<guildId>:<roleId>
        if (customId.startsWith('optag_pick:')) {
          const opTagService = require('../../modules/opTagService');
          await opTagService.handleButtonPick(interaction, client);
          return;
        }

        // Custom registered button handlers
        const handler = client.buttons.get(customId);
        if (handler) {
          await handler(interaction, client);
        }
      }

      // 3. Handle Modals
      else if (interaction.isModalSubmit()) {
        const customId = interaction.customId;

        // Leveling interactive hub modals: modal_level_
        if (customId.startsWith('modal_level_')) {
          const levelingHub = require('../../modules/levelingHub');
          await levelingHub.handleModal(interaction, client);
          return;
        }

        // Temp Voice modals: modal_vc_rename_, modal_vc_limit_
        if (customId.startsWith('modal_vc_')) {
          const voiceManager = require('../../modules/voiceManager');
          await voiceManager.handleModal(interaction, client);
          return;
        }

        // Voice interactive hub modals: modal_vchub_
        if (customId.startsWith('modal_vchub_')) {
          const voiceHub = require('../../modules/voiceHub');
          await voiceHub.handleModal(interaction, client);
          return;
        }

        // Birthday registration modal
        if (customId === 'modal_birthday_register') {
          const birthdayService = require('../../modules/birthdayService');
          await birthdayService.handleModalSubmit(interaction, client);
          return;
        }

        // Ticket creation modal
        if (customId.startsWith('modal_ticket_')) {
          const ticketHandler = require('../../modules/ticketManager');
          await ticketHandler.handleModal(interaction, client);
          return;
        }

        // Moderation interactive hub modals: modal_mod_
        if (customId.startsWith('modal_mod_')) {
          const moderationHub = require('../../modules/moderationHub');
          await moderationHub.handleModal(interaction, client);
          return;
        }

        const handler = client.modals.get(customId);
        if (handler) {
          await handler(interaction, client);
        }
      }

      // 4. Handle String Select Menus
      else if (interaction.isStringSelectMenu()) {
        const customId = interaction.customId;

        // Leveling interactive hub action select menu
        if (customId === 'select_level_action') {
          const levelingHub = require('../../modules/levelingHub');
          await levelingHub.handleSelectMenu(interaction, client);
          return;
        }

        // Birthday interactive hub action select menu
        if (customId === 'select_bday_action') {
          const birthdayHub = require('../../modules/birthdayHub');
          await birthdayHub.handleSelectMenu(interaction, client);
          return;
        }

        // Voice interactive hub action select menu
        if (customId === 'select_vchub_action') {
          const voiceHub = require('../../modules/voiceHub');
          await voiceHub.handleSelectMenu(interaction, client);
          return;
        }

        // Ticket interactive hub action select menu
        if (customId === 'select_tickethub_action') {
          const ticketHub = require('../../modules/ticketHub');
          await ticketHub.handleSelectMenu(interaction, client);
          return;
        }

        // Moderation interactive hub action select menu
        if (customId === 'select_mod_action') {
          const moderationHub = require('../../modules/moderationHub');
          await moderationHub.handleSelectMenu(interaction, client);
          return;
        }

        // Server tools interactive hub action select menu
        if (customId === 'select_tools_action') {
          const serverToolsHub = require('../../modules/serverToolsHub');
          await serverToolsHub.handleSelectMenu(interaction, client);
          return;
        }

        // Games interactive hub action select menu
        if (customId === 'select_games_action') {
          const gamesHub = require('../../modules/gamesHub');
          await gamesHub.handleSelectMenu(interaction, client);
          return;
        }

        // Module toggle select menu
        if (customId === 'select_module_toggle') {
          if (!isOwnerOrAdmin(interaction.member || interaction.user, interaction.guild, client)) {
            return interaction.reply({ content: '🚫 Administrator permission required.', ephemeral: true });
          }

          const modulesCommand = require('../../commands/general/modules');
          const guildId = interaction.guildId;
          const selectedKey = interaction.values[0];

          const current = await guildService.getSettings(guildId);
          const currentVal = current?.modules?.[selectedKey] !== false;
          const newVal = !currentVal;

          const updated = await guildService.updateSettings(guildId, {
            [`modules.${selectedKey}`]: newVal
          });

          const panel = modulesCommand.buildModulesPanel(updated, interaction.guild);
          await interaction.update({ embeds: panel.embeds, components: panel.components });
          return;
        }

        // Emoji manager select menus: emoji_pack_select, emoji_select_
        if (customId === 'emoji_pack_select' || customId.startsWith('emoji_select_')) {
          const emojiManager = require('../../modules/emojiManager');
          await emojiManager.handleSelectMenu(interaction, client);
          return;
        }

        const handler = client.selectMenus.get(customId);
        if (handler) {
          await handler(interaction, client);
        }
      }

      // 5. Handle Channel Select Menus
      else if (interaction.isChannelSelectMenu()) {
        const customId = interaction.customId;

        // Level announcement channel picker
        if (customId === 'select_level_channel') {
          const levelingHub = require('../../modules/levelingHub');
          await levelingHub.handleChannelSelect(interaction, client);
          return;
        }

        // Birthday channel pickers
        if (customId.startsWith('select_bday_channel_')) {
          const birthdayHub = require('../../modules/birthdayHub');
          await birthdayHub.handleChannelSelect(interaction, client);
          return;
        }

        // Ticket channel pickers
        if (customId.startsWith('select_tickethub_')) {
          const ticketHub = require('../../modules/ticketHub');
          await ticketHub.handleChannelSelect(interaction, client);
          return;
        }

        // Games channel pickers
        if (customId.startsWith('select_games_channel_')) {
          const gamesHub = require('../../modules/gamesHub');
          await gamesHub.handleChannelSelect(interaction, client);
          return;
        }

        // Moderation channel pickers
        if (customId.startsWith('select_mod_channel_')) {
          const moderationHub = require('../../modules/moderationHub');
          await moderationHub.handleChannelSelect(interaction, client);
          return;
        }
      }
    } catch (err) {
      logger.error('Error handling interaction:', err);
      const errorEmbed = new EmbedBuilder()
        .setColor(COLORS.ERROR)
        .setTitle('⚠️ An Unexpected Error Occurred')
        .setDescription('There was an issue executing this interaction. Please try again later.');

      if (interaction.replied || interaction.deferred) {
        await interaction.followUp({ embeds: [errorEmbed], ephemeral: true }).catch(() => {});
      } else {
        await interaction.reply({ embeds: [errorEmbed], ephemeral: true }).catch(() => {});
      }
    }
  }
};

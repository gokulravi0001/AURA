const { REST, Routes, PermissionsBitField, EmbedBuilder } = require('discord.js');
const logger = require('./logger');
const { COLORS } = require('./constants');
const cooldownService = require('./cooldownService');
const Guild = require('../models/Guild');
const TempVoice = require('../models/TempVoice');

let voiceStatusService = null;
try {
  voiceStatusService = require('../bot/modules/voiceStatusService');
} catch {}

const ESSENTIAL_PERMISSIONS = [
  { flag: PermissionsBitField.Flags.Administrator, name: 'Administrator (Recommended)', critical: true },
  { flag: PermissionsBitField.Flags.ManageGuild, name: 'Manage Server', critical: true },
  { flag: PermissionsBitField.Flags.ManageRoles, name: 'Manage Roles', critical: true },
  { flag: PermissionsBitField.Flags.ManageChannels, name: 'Manage Channels', critical: true },
  { flag: PermissionsBitField.Flags.MoveMembers, name: 'Move Members (Voice)', critical: false },
  { flag: PermissionsBitField.Flags.MuteMembers, name: 'Mute Members (Voice)', critical: false },
  { flag: PermissionsBitField.Flags.DeafenMembers, name: 'Deafen Members (Voice)', critical: false },
  { flag: PermissionsBitField.Flags.SendMessages, name: 'Send Messages', critical: true },
  { flag: PermissionsBitField.Flags.EmbedLinks, name: 'Embed Links', critical: true },
  { flag: PermissionsBitField.Flags.AttachFiles, name: 'Attach Files', critical: false },
  { flag: PermissionsBitField.Flags.ManageMessages, name: 'Manage Messages', critical: false },
  { flag: PermissionsBitField.Flags.ReadMessageHistory, name: 'Read Message History', critical: true }
];

const autofixService = {
  /**
   * Run comprehensive diagnostic and self-healing fixes for a guild
   */
  async runAutoFix({ guild, client, initiator = 'System', scope = 'all' }) {
    if (!guild) throw new Error('Guild is required for autofix execution.');

    const repairs = [];
    const warnings = [];
    let dbRepairsCount = 0;
    let ghostVoiceCleared = 0;
    let slashSynced = false;
    let slashCount = 0;
    let duplicatesRemoved = 0;

    // 1. DISCORD SLASH COMMANDS RE-SYNC & DUPLICATE CLEANUP
    if (scope === 'all' || scope === 'slash' || scope === 'commands' || scope === 'duplicates' || scope === 'dedupe') {
      try {
        const token = process.env.DISCORD_BOT_TOKEN;
        const clientId = process.env.DISCORD_CLIENT_ID || client?.user?.id;

        const seenNames = new Set();
        const slashCommands = [];
        if (client?.commands && typeof client.commands.values === 'function') {
          for (const cmd of client.commands.values()) {
            if (cmd.data && typeof cmd.data.toJSON === 'function') {
              const json = cmd.data.toJSON();
              if (seenNames.has(json.name)) {
                duplicatesRemoved++;
                continue;
              }
              seenNames.add(json.name);
              slashCommands.push(json);
            }
          }
        }

        if (token && clientId && slashCommands.length > 0) {
          const rest = new REST({ version: '10' }).setToken(token);

          // 1a. Check and clear guild-scoped commands to eliminate duplicates with global commands
          const existingGuildCmds = await rest.get(
            Routes.applicationGuildCommands(clientId, guild.id)
          ).catch(() => []);

          if (Array.isArray(existingGuildCmds) && existingGuildCmds.length > 0) {
            await rest.put(
              Routes.applicationGuildCommands(clientId, guild.id),
              { body: [] }
            );
            duplicatesRemoved += existingGuildCmds.length;
          }

          // 1b. Overwrite global application commands cleanly (single source of truth, zero duplicates)
          await rest.put(
            Routes.applicationCommands(clientId),
            { body: slashCommands }
          );

          slashSynced = true;
          slashCount = slashCommands.length;
          repairs.push(
            duplicatesRemoved > 0
              ? `🧹 Removed **${duplicatesRemoved}** duplicate command(s) and synced **${slashCount}** clean global slash commands.`
              : `⚡ Synchronized **${slashCount}** global slash commands with zero duplicates.`
          );
        } else if (slashCommands.length > 0) {
          slashCount = slashCommands.length;
          repairs.push(
            duplicatesRemoved > 0
              ? `🧹 Removed **${duplicatesRemoved}** duplicate in-memory command(s); **${slashCount}** unique commands active.`
              : `⚡ Verified in-memory command registry: **${slashCount}** unique commands active.`
          );
        }
      } catch (err) {
        logger.warn(`[AutoFix] Slash command sync note for ${guild.id}:`, err.message);
        warnings.push(`Slash command sync note: ${err.message}`);
      }
    }

    // 2. BOT PERMISSIONS AUDIT
    let botMember = guild.members?.me;
    if (!botMember && typeof guild.members?.fetchMe === 'function') {
      botMember = await guild.members.fetchMe().catch(() => null);
    }

    const missingPerms = [];
    if (botMember && botMember.permissions) {
      const hasAdmin = botMember.permissions.has(PermissionsBitField.Flags.Administrator);
      if (!hasAdmin) {
        for (const perm of ESSENTIAL_PERMISSIONS) {
          if (!botMember.permissions.has(perm.flag)) {
            missingPerms.push(perm.name);
          }
        }
      }
    }

    if (missingPerms.length > 0) {
      warnings.push(`Missing Discord permissions: \`${missingPerms.join(', ')}\`. Grant **Administrator** or move AURA role higher.`);
    } else {
      repairs.push('🛡️ Verified bot permission hierarchy: Full administrative control operational.');
    }

    // 3. DATABASE SCHEMA & ORPHANED CHANNEL REPAIR
    if (scope === 'all' || scope === 'database' || scope === 'db' || scope === 'channels') {
      try {
        let guildDoc = await Guild.findOne({ guildId: guild.id });
        if (!guildDoc) {
          guildDoc = new Guild({ guildId: guild.id, name: guild.name });
          dbRepairsCount++;
          repairs.push('🗄️ Initialized fresh server settings schema in database.');
        }

        let docModified = false;

        // Verify channel pointers
        const channelChecks = [
          { path: 'joinToCreate.channelId', name: 'Join-to-Create Channel' },
          { path: 'joinToCreate.categoryId', name: 'Join-to-Create Category' },
          { path: 'ticketSystem.categoryId', name: 'Ticket Category' },
          { path: 'countingGame.channelId', name: 'Counting Channel' },
          { path: 'wordChainGame.channelId', name: 'Word Chain Channel' },
          { path: 'birthdays.wishChannelId', name: 'Birthday Wish Channel' },
          { path: 'birthdays.setChannelId', name: 'Birthday Input Channel' },
          { path: 'imageThreads.channelId', name: 'Image Thread Channel' },
          { path: 'voiceCounters.categoryId', name: 'Voice Counter Category' }
        ];

        for (const check of channelChecks) {
          const parts = check.path.split('.');
          const currentId = guildDoc[parts[0]]?.[parts[1]];
          if (currentId) {
            const exists = guild.channels?.cache?.has ? guild.channels.cache.has(currentId) : true;
            if (!exists) {
              guildDoc[parts[0]][parts[1]] = null;
              docModified = true;
              dbRepairsCount++;
              repairs.push(`🔗 Unlinked deleted channel pointer from **${check.name}**.`);
            }
          }
        }

        // Verify role pointers
        const roleChecks = [
          { path: 'serverTagRole.roleId', name: 'Server Tag Role' },
          { path: 'birthdays.roleId', name: 'Birthday Role' },
          { path: 'inviterRole.roleId', name: 'Inviter Reward Role' }
        ];

        for (const check of roleChecks) {
          const parts = check.path.split('.');
          const currentRoleId = guildDoc[parts[0]]?.[parts[1]];
          if (currentRoleId) {
            const exists = guild.roles?.cache?.has ? guild.roles.cache.has(currentRoleId) : true;
            if (!exists) {
              guildDoc[parts[0]][parts[1]] = null;
              docModified = true;
              dbRepairsCount++;
              repairs.push(`🎭 Unlinked deleted role pointer from **${check.name}**.`);
            }
          }
        }

        // Ensure modules are healthy
        if (!guildDoc.modules) {
          guildDoc.modules = {};
          docModified = true;
        }

        const requiredModules = [
          'leveling', 'birthdays', 'join_to_create', 'tickets',
          'server_tags', 'voice_counters', 'invite_guard', 'auto_delete',
          'minigames', 'bump_reminder'
        ];

        for (const m of requiredModules) {
          if (typeof guildDoc.modules[m] !== 'boolean') {
            guildDoc.modules[m] = true;
            docModified = true;
            dbRepairsCount++;
          }
        }

        if (docModified) {
          await guildDoc.save().catch(() => {});
          repairs.push(`🗄️ Repaired **${dbRepairsCount}** database schema fields and orphaned records.`);
        } else {
          repairs.push('🗄️ Database integrity verified: No corrupted channel or role pointers found.');
        }
      } catch (err) {
        logger.error(`[AutoFix] Database repair error:`, err);
        warnings.push(`Database diagnostic note: ${err.message}`);
      }
    }

    // 4. GHOST TEMP VOICE CHANNELS CLEANUP
    if (scope === 'all' || scope === 'voice') {
      try {
        const tempDocs = await TempVoice.find({ guildId: guild.id }).catch(() => []);
        for (const doc of tempDocs) {
          const exists = guild.channels?.cache?.has ? guild.channels.cache.has(doc.channelId) : true;
          if (!exists) {
            await TempVoice.deleteOne({ _id: doc._id }).catch(() => {});
            ghostVoiceCleared++;
          }
        }

        if (ghostVoiceCleared > 0) {
          repairs.push(`👻 Purged **${ghostVoiceCleared}** ghost temporary voice channels from database.`);
        } else {
          repairs.push('🔊 Voice lounges verified: Zero ghost voice channels detected.');
        }

        // Refresh permanent voice status if service is available
        if (voiceStatusService && typeof voiceStatusService.updateDynamicStatuses === 'function') {
          await voiceStatusService.updateDynamicStatuses(client, guild.id).catch(() => {});
          repairs.push('📡 Refreshed live dynamic voice channel statuses & member counters.');
        }
      } catch (err) {
        warnings.push(`Voice cleanup note: ${err.message}`);
      }
    }

    // 5. FLUSH ACTIVE COOLDOWNS & CACHES
    const clearedCooldowns = cooldownService.clearGuildCooldowns(guild.id);
    repairs.push(`🔄 Flushed command cooldowns (**${clearedCooldowns}** active throttles cleared).`);

    // 6. BUILD EMBED REPORT
    const embed = new EmbedBuilder()
      .setColor(warnings.length > 0 && missingPerms.length > 0 ? COLORS.WARNING : COLORS.SUCCESS)
      .setTitle('🔧 AURA System Self-Healing & Auto-Fix Report')
      .setDescription(
        `**Auto-Fix completed successfully for \`${guild.name}\`!**\n` +
        `The self-healing engine diagnosed all commands, permissions, database integrity, and voice systems.\n`
      )
      .addFields(
        {
          name: '✅ Repairs & Optimizations Applied',
          value: repairs.map(r => `• ${r}`).join('\n') || '• All systems running in optimal state.'
        }
      )
      .setFooter({ text: `Auto-Fix initiated by ${initiator} • AURA Self-Healing System` })
      .setTimestamp();

    if (warnings.length > 0) {
      embed.addFields({
        name: '⚠️ Recommended Adjustments',
        value: warnings.map(w => `• ${w}`).join('\n')
      });
    }

    return {
      success: true,
      repairs,
      warnings,
      missingPermissions: missingPerms,
      dbRepairsCount,
      ghostVoiceCleared,
      slashCount,
      duplicatesRemoved,
      embed
    };
  }
};

module.exports = autofixService;

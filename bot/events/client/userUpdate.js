const guildService = require('../../../shared/guildService');
const logger = require('../../../shared/logger');
const serverTagService = require('../../modules/serverTagService');
const opTagService = require('../../modules/opTagService');

function didPrimaryGuildChange(oldUser, newUser) {
  if (oldUser?.partial) return true;

  const oldPg = oldUser?.primaryGuild ?? null;
  const newPg = newUser?.primaryGuild ?? null;

  if (!oldPg && !newPg) return false;
  if (!oldPg || !newPg) return true;

  return (
    oldPg.identityGuildId !== newPg.identityGuildId ||
    oldPg.identityEnabled !== newPg.identityEnabled ||
    oldPg.tag !== newPg.tag ||
    oldPg.badge !== newPg.badge
  );
}

module.exports = {
  name: 'userUpdate',
  async execute(oldUser, newUser, client) {
    try {
      if (!newUser?.id || !didPrimaryGuildChange(oldUser, newUser)) return;

      const oldTargetGuildId = oldUser?.primaryGuild?.identityGuildId || null;
      const newTargetGuildId = newUser?.primaryGuild?.identityGuildId || null;

      for (const guild of client.guilds.cache.values()) {
        const memberInCache = guild.members.cache.has(newUser.id);
        const matchesOldOrNewTagGuild =
          guild.id === oldTargetGuildId || guild.id === newTargetGuildId;

        if (!memberInCache && !matchesOldOrNewTagGuild) continue;

        const settings = await guildService.getSettings(guild.id);
        if (settings?.botOffline) continue;

        const hasServerTagRole =
          settings?.modules?.server_tag_role !== false &&
          settings?.serverTagRole?.enabled &&
          settings?.serverTagRole?.roleId;

        const hasOpTag =
          settings?.modules?.server_tag_role !== false &&
          settings?.opTag?.enabled &&
          Array.isArray(settings?.opTag?.roles) &&
          settings.opTag.roles.length > 0;

        if (!hasServerTagRole && !hasOpTag) {
          continue;
        }

        if (hasServerTagRole && !settings.serverTagRole.includeBots && newUser.bot) continue;
        if (!hasServerTagRole && newUser.bot) continue;

        const member =
          guild.members.cache.get(newUser.id) ||
          (await guild.members.fetch(newUser.id).catch(() => null));
        if (!member) continue;

        if (hasServerTagRole) {
          await serverTagService.syncMember(member, settings, client, {
            source: 'userUpdate'
          });
        }

        if (hasOpTag) {
          const targetTagGuildId = settings.serverTagRole?.serverTagId || guild.id;
          const hadTagBefore =
            oldUser?.primaryGuild?.identityGuildId === targetTagGuildId &&
            oldUser?.primaryGuild?.identityEnabled !== false;
          const hasTagNow =
            newUser?.primaryGuild?.identityGuildId === targetTagGuildId &&
            newUser?.primaryGuild?.identityEnabled !== false;

          if (!hadTagBefore && hasTagNow) {
            await opTagService.handleTagAdopted(member, settings, client);
          } else if (hadTagBefore && !hasTagNow) {
            await opTagService.handleTagRemoved(member, settings);
          }
        }
      }
    } catch (err) {
      logger.error('userUpdate Server Tag handler error:', err.message);
    }
  }
};

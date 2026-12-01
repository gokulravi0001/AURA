const Guild = require('../../models/Guild');
const logger = require('../../shared/logger');

const countingService = {
  async handleMessage(message, settings) {
    if (!message || !message.content || message.author.bot) return false;

    const content = message.content.trim();
    // Check if the message is purely a number
    if (!/^-?\d+$/.test(content)) return false;

    const submittedNumber = parseInt(content, 10);
    const counting = settings.countingGame || {
      currentNumber: 0,
      lastUserId: null,
      allowConsecutive: false,
      continueOnMistake: true,
      highScore: 0
    };
    const expectedNumber = (counting.currentNumber || 0) + 1;
    const continueOnMistake = counting.continueOnMistake !== false;

    // Check consecutive user (same user counting twice in a row)
    if (!counting.allowConsecutive && counting.lastUserId === message.author.id && counting.currentNumber > 0) {
      await message.react('❌').catch(() => {});

      if (continueOnMistake) {
        await message.channel.send(
          `⚠️ <@${message.author.id}>, you cannot count two numbers in a row! Wait for someone else to say **${expectedNumber}**!`
        );
        return true;
      }

      await message.channel.send(`⚠️ <@${message.author.id}> ruined the streak! You cannot count two numbers in a row. Count resets to **0**! (Highest Streak: **${counting.highScore}**)`);

      await Guild.updateOne(
        { guildId: message.guild.id },
        {
          $set: {
            'countingGame.currentNumber': 0,
            'countingGame.lastUserId': null
          }
        }
      );
      if (settings.countingGame) {
        settings.countingGame.currentNumber = 0;
        settings.countingGame.lastUserId = null;
      }
      return true;
    }

    // Check correct number
    if (submittedNumber !== expectedNumber) {
      await message.react('❌').catch(() => {});

      if (continueOnMistake) {
        await message.channel.send(
          `❌ <@${message.author.id}> said **${submittedNumber}**, but the next number is **${expectedNumber}**! Keep going from **${expectedNumber}**!`
        );
        return true;
      }

      const brokenCount = counting.currentNumber;
      await message.channel.send(`❌ <@${message.author.id}> said **${submittedNumber}**, but the next number was **${expectedNumber}**! The streak ended at **${brokenCount}**. Starting over at **1**!`);

      await Guild.updateOne(
        { guildId: message.guild.id },
        {
          $set: {
            'countingGame.currentNumber': 0,
            'countingGame.lastUserId': null
          }
        }
      );
      if (settings.countingGame) {
        settings.countingGame.currentNumber = 0;
        settings.countingGame.lastUserId = null;
      }
      return true;
    }

    // Correct Number! React with ✅ (Right)
    await message.react('✅').catch(() => {});
    const newHighScore = Math.max(counting.highScore || 0, submittedNumber);

    if (submittedNumber > (counting.highScore || 0) && submittedNumber % 10 === 0) {
      await message.channel.send(`🔥 **New High Score:** **${submittedNumber}**! Keep going!`).catch(() => {});
    }

    await Guild.updateOne(
      { guildId: message.guild.id },
      {
        $set: {
          'countingGame.currentNumber': submittedNumber,
          'countingGame.lastUserId': message.author.id,
          'countingGame.highScore': newHighScore
        }
      }
    );
    if (settings.countingGame) {
      settings.countingGame.currentNumber = submittedNumber;
      settings.countingGame.lastUserId = message.author.id;
      settings.countingGame.highScore = newHighScore;
    }

    return true;
  }
};

module.exports = countingService;


require('dotenv').config();

const {
  Client,
  GatewayIntentBits,
  Events,
  REST,
  Routes,
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags
} = require('discord.js');

const client = new Client({
  intents: [GatewayIntentBits.Guilds]
});

const required = [
  'BOT_TOKEN',
  'CLIENT_ID',
  'GUILD_ID',
  'PANEL_CHANNEL_ID',
  'RECRUIT_CHANNEL_ID',
  'RECRUIT_ROLE_ID'
];

for (const key of required) {
  if (!process.env[key]) {
    console.error(`環境変数がありません: ${key}`);
    process.exit(1);
  }
}

const {
  BOT_TOKEN,
  CLIENT_ID,
  GUILD_ID,
  PANEL_CHANNEL_ID,
  RECRUIT_CHANNEL_ID,
  RECRUIT_ROLE_ID
} = process.env;

const rest = new REST({ version: '10' }).setToken(BOT_TOKEN);

const commands = [
  new SlashCommandBuilder()
    .setName('募集パネル')
    .setDescription('ゲーム募集パネルを設置します')
];

function isMaintenance() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Tokyo',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(new Date());

  const hour = Number(parts.find(p => p.type === 'hour').value);
  const minute = Number(parts.find(p => p.type === 'minute').value);

  return hour === 23 && minute >= 59 || hour < 10;
}

function panelEmbed() {
  return new EmbedBuilder()
    .setColor(0x3498DB)
    .setTitle('ゲーム募集')
    .setDescription('下のボタンからゲームメンバーを募集できます！');
}

function panelRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('gt7_create')
      .setLabel('ゲーム募集をする')
      .setStyle(ButtonStyle.Primary)
  );
}

function joinRow(count) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('gt7_join')
      .setLabel(`いけます！ (${count})`)
      .setStyle(ButtonStyle.Primary)
  );
}

function recruitmentEmbed(ownerId, participants = []) {
  const embed = new EmbedBuilder()
    .setColor(0x3498DB)
    .setTitle('ゲーム募集')
    .setDescription(
      '**今からゲームできる人いる〜？**\n\n' +
      `募集者：<@${ownerId}>`
    );

  embed.addFields({
    name: `参加者 (${participants.length}人)`,
    value: participants.length
      ? participants.map(id => `<@${id}>`).join('\n')
      : 'まだいません'
  });

  return embed;
}

async function sendMaintenance(interaction) {
  await interaction.reply({
    content: '現在サーバーメンテナンス中です。\n稼働時間：10:00〜23:59',
    flags: MessageFlags.Ephemeral
  });
}

client.once(Events.ClientReady, async () => {
  console.log(`${client.user.tag} 起動しました`);

  try {
    await rest.put(
      Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID),
      { body: commands }
    );

    console.log('コマンド登録完了');
  } catch (error) {
    console.error('コマンド登録エラー:', error);
  }
});

client.on(Events.InteractionCreate, async interaction => {
  try {
    const isTarget =
      interaction.isChatInputCommand() ||
      interaction.isButton();

    if (!isTarget) return;

    if (isMaintenance()) {
      await sendMaintenance(interaction);
      return;
    }

    // パネル設置
    if (
      interaction.isChatInputCommand() &&
      interaction.commandName === '募集パネル'
    ) {
      await interaction.deferReply({
        flags: MessageFlags.Ephemeral
      });

      const channel = await client.channels.fetch(PANEL_CHANNEL_ID);

      if (!channel || !channel.isTextBased()) {
        throw new Error('パネルチャンネルが見つかりません');
      }

      await channel.send({
        embeds: [panelEmbed()],
        components: [panelRow()]
      });

      await interaction.deleteReply();
      console.log('パネル設置完了');
      return;
    }

    // 募集作成
    if (
      interaction.isButton() &&
      interaction.customId === 'gt7_create'
    ) {
      const channel = await client.channels.fetch(RECRUIT_CHANNEL_ID);

      if (!channel || !channel.isTextBased()) {
        throw new Error('募集チャンネルが見つかりません');
      }

      await channel.send({
        content: `-# <@&${RECRUIT_ROLE_ID}>`,
        embeds: [recruitmentEmbed(interaction.user.id)],
        components: [joinRow(0)],
        allowedMentions: {
          roles: [RECRUIT_ROLE_ID],
          users: [interaction.user.id]
        }
      });

      await interaction.deferUpdate();
      return;
    }

    // 参加・参加解除
    if (
      interaction.isButton() &&
      interaction.customId === 'gt7_join'
    ) {
      const message = interaction.message;
      const embed = message.embeds[0];

      if (!embed) {
        throw new Error('募集Embedが見つかりません');
      }

      const ownerMatch = embed.description?.match(/<@!?(\d+)>/);
      const roleMatch = message.content.match(/<@&(\d+)>/);

      if (!ownerMatch || !roleMatch) {
        throw new Error('募集情報を取得できません');
      }

      const field = embed.fields?.find(f =>
        f.name.startsWith('参加者')
      );

      const participants = field
        ? [...field.value.matchAll(/<@!?(\d+)>/g)]
            .map(match => match[1])
        : [];

      const userId = interaction.user.id;
      const index = participants.indexOf(userId);

      if (index >= 0) {
        participants.splice(index, 1);
      } else {
        participants.push(userId);
      }

      await interaction.update({
        embeds: [
          recruitmentEmbed(ownerMatch[1], participants)
        ],
        components: [joinRow(participants.length)],
        allowedMentions: { parse: [] }
      });

      return;
    }

  } catch (error) {
    console.error('処理エラー:', error);

    if (!interaction.replied && !interaction.deferred) {
      await interaction.reply({
        content: '処理中にエラーが発生しました。',
        flags: MessageFlags.Ephemeral
      }).catch(() => {});
    }
  }
});

client.login(BOT_TOKEN);

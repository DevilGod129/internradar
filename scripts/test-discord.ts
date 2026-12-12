import { DiscordNotifier } from '../lib/discord';

async function main() {
  const webhookUrl = process.env.DISCORD_WEBHOOK_URL;
  if (!webhookUrl) {
    console.error('Error: DISCORD_WEBHOOK_URL is not set');
    process.exit(1);
  }

  const notifier = new DiscordNotifier(webhookUrl);

  await notifier.send({
    siteName: 'internradar test',
    title: 'internradar test message',
    deadlineText: null,
    applyUrl: null,
    pageUrl: 'https://internradar.example.com/test',
  });

  console.log('Discord test message sent.');
}

main().catch((err) => {
  console.error('test-discord failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});

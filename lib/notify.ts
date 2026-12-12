export interface NotificationPayload {
  siteName: string;
  title: string;
  deadlineText: string | null;
  applyUrl: string | null;
  pageUrl: string;
}

export interface Notifier {
  send(n: NotificationPayload): Promise<void>;
}

export class ConsoleNotifier implements Notifier {
  private readonly log: (msg: string) => void;

  constructor(log: (msg: string) => void = console.log) {
    this.log = log;
  }

  async send(n: NotificationPayload): Promise<void> {
    const deadline = n.deadlineText ?? 'Not specified';
    const link = n.applyUrl ?? n.pageUrl;
    const lines = [
      `[ALERT] ${n.siteName} — ${n.title}`,
      `  Deadline: ${deadline}`,
      `  Apply: ${link}`,
      ...(n.applyUrl && n.applyUrl !== n.pageUrl ? [`  Page: ${n.pageUrl}`] : []),
    ];
    this.log(lines.join('\n'));
  }
}

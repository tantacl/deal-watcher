import nodemailer from 'nodemailer';
import type { Env } from './types';
import type { Secrets } from './secrets';
export interface Message {
  from?: string;
  to: string[];
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
  markdown?: string;
}
export const gmailTransport = (account: Secrets['gmail']) =>
  nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: account,
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 30000,
  });
// Errors starting with this mean the message was certainly not accepted, so it
// is safe to send again. Any other failure might have been delivered.
export const refused = (error?: string | null) => !!error?.startsWith('Email provider ');
export async function sendMail(env: Env, { markdown, ...message }: Message, key: string): Promise<{ id?: string }> {
  if (env.ALERTS && !env.GMAIL && !env.RESEND_API_KEY) {
    const response = await fetch(`https://api.github.com/repos/${env.ALERTS.repo}/issues`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.ALERTS.token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'User-Agent': 'deal-watcher' },
      body: JSON.stringify({ title: message.subject, body: markdown ?? message.text }),
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error(`Email provider HTTP ${response.status}`);
    return { id: String(((await response.json()) as { number: number }).number) };
  }
  // The hosted check stores no address with its watches.
  if (env.INBOX) message.to = [env.INBOX];
  if (env.GMAIL) {
    const transport = gmailTransport(env.GMAIL);
    try {
      const sent = await transport.sendMail({
        ...message,
        from: { name: 'Shoe Deal Watcher', address: env.GMAIL.user },
        messageId: `<${key.replace(/[^\w.-]/g, '-')}@deal-watcher.local>`,
      });
      return { id: sent.messageId };
    } catch (error) {
      const { code, responseCode, command } = error as { code?: string; responseCode?: number; command?: string };
      if (responseCode || code === 'EAUTH' || code === 'EDNS' || command === 'CONN')
        throw new Error(`Email provider refused: Gmail ${responseCode ?? code}`);
      throw new Error(`Gmail connection lost: ${code ?? 'unknown'}`);
    } finally {
      transport.close();
    }
  }
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify(message),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Email provider HTTP ${response.status}`);
  return (await response.json()) as { id?: string };
}

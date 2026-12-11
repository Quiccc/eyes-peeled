import nodemailer from 'nodemailer';

import type { Env } from '../env';

/**
 * Outgoing email (today: report alerts to the admins). Plain text only: what players write ends up in
 * these mails, and a text body can't carry markup or links that pretend to be something else.
 */

export type Mail = { to: string; subject: string; text: string };

export type Mailer = {
  send(mail: Mail): Promise<void>;
};

/** SMTP from SMTP_URL (e.g. smtps://user:app-password@smtp.gmail.com:465), or null when email isn't set up. */
export function mailerFor(env: Env): Mailer | null {
  if (!env.SMTP_URL || !env.MAIL_FROM) return null;
  const transport = nodemailer.createTransport(env.SMTP_URL);
  return {
    async send(mail) {
      await transport.sendMail({ from: env.MAIL_FROM, to: mail.to, subject: oneLine(mail.subject), text: mail.text });
    },
  };
}

/** Collapse whitespace (newlines included) so a value can't start new lines or headers. */
export function oneLine(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

/** A player's text quoted on one line, cut to `max` characters. */
export function quoted(s: string, max = 200): string {
  const line = oneLine(s);
  return `"${line.length > max ? `${line.slice(0, max - 1)}…` : line}"`;
}

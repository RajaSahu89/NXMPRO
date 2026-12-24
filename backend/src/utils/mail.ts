import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
export class MailError extends Error {
  constructor(public friendly: string, cause?: unknown) { super(friendly + (cause ? ` (${(cause as any)?.message ?? cause})` : '')); }
}

const useSmtp = !!(env.smtpHost && env.smtpUser && env.smtpPass);
const useBrevo = !!env.brevoApiKey;
export const mailConfigured = useBrevo || useSmtp;

const transport = useSmtp
  ? nodemailer.createTransport({
      host: env.smtpHost, port: env.smtpPort,
      secure: env.smtpPort === 465,  
      requireTLS: env.smtpPort === 587, 
      auth: { user: env.smtpUser, pass: env.smtpPass },
      family: 4,                             
      connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000,
    } as any)
  : null;

const fromAddress = () => env.mailFrom || env.smtpUser;
const fromHeader = () => {
  const f = fromAddress();
  return f.includes('<') ? f : `"NEXORA HRMS" <${f}>`;
};

function explain(e: any): MailError {
  const code = e?.code as string | undefined;
  const msg = String(e?.message ?? '');
  if (code === 'EAUTH' || /535|Invalid login|Username and Password not accepted/i.test(msg))
    return new MailError('The mail server rejected the login. For Gmail, turn on 2-Step Verification and use a 16-character App Password in SMTP_PASS (not your normal password).', e);
  if (code === 'ETIMEDOUT' || code === 'ECONNECTION' || code === 'ESOCKET' || code === 'ECONNREFUSED' || code === 'ENOTFOUND')
    return new MailError('Could not reach the mail server. Check SMTP_HOST/SMTP_PORT. Some hosts (including Render free) block SMTP; set BREVO_API_KEY to send over HTTPS instead.', e);
  if (/sender|from address|not verified|unauthorized/i.test(msg))
    return new MailError('The sender address is not allowed. MAIL_FROM must be your SMTP_USER address (or a sender verified in Brevo).', e);
  return new MailError('The email could not be sent. Check the server console for details.', e);
}

async function viaBrevo(to: string, subject: string, text: string, html: string) {
  const f = fromAddress();
  const m = f.match(/^(.*)<(.+)>$/);
  const sender = m ? { name: m[1].trim().replace(/^"|"$/g, '') || 'NEXORA HRMS', email: m[2].trim() } : { name: 'NEXORA HRMS', email: f };
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': env.brevoApiKey, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ sender, to: [{ email: to }], subject, textContent: text, htmlContent: html }),
  });
  if (!res.ok) throw new Error(`Brevo ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

export async function sendMail(to: string, subject: string, text: string, html?: string) {
  const body = html ?? `<p>${text.replace(/\n/g, '<br>')}</p>`;
  if (!mailConfigured) {
    if (env.isProd) throw new MailError('Email is not set up on the server. Add SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and MAIL_FROM (or BREVO_API_KEY).');
    console.log(`\n[NEXORA MAIL - SMTP not configured, printing instead]\nTo: ${to}\n${subject}\n${text}\n`);
    return;
  }
  try {
    if (useBrevo) await viaBrevo(to, subject, text, body);
    else await transport!.sendMail({ from: fromHeader(), to, subject, text, html: body });
  } catch (e: any) {
    console.error(`[NEXORA MAIL] Sending to ${to} failed:`, e?.code ?? '', e?.message ?? e);
    throw explain(e);
  }
}
export async function checkMailSetup() {
  if (useBrevo) return console.log('  Mail: using Brevo HTTPS API');
  if (!useSmtp) return console.log('  Mail: SMTP not configured - emails are printed in this terminal (development only)');
  try { await transport!.verify(); console.log(`  Mail: SMTP login OK (${env.smtpHost}:${env.smtpPort}, from ${fromAddress()})`); }
  catch (e: any) { console.warn(`  Mail: SMTP check FAILED -> ${explain(e).friendly}\n        ${e?.message}`); }
}

const button = (url: string, label: string) =>
  `<p style="margin:24px 0"><a href="${url}" style="background:#E4002B;color:#fff;text-decoration:none;padding:12px 22px;border-radius:12px;font-weight:700;display:inline-block">${label}</a></p>
   <p style="font-size:12px;color:#64748b">If the button does not work, copy this link into your browser:<br>${url}</p>`;
const page = (title: string, intro: string, url: string, label: string, note: string) =>
  `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:520px;margin:auto;padding:24px;color:#0f172a">
    <h2 style="margin:0 0 4px">NEXORA <span style="color:#E4002B">HRMS</span></h2><h3 style="margin:16px 0 8px">${title}</h3>
    <p>${intro}</p>${button(url, label)}<p style="font-size:12px;color:#64748b">${note}</p></div>`;

type Kind = 'invite' | 'reset' | 'verify';
const COPY: Record<Kind, { hours: number; path: string; subject: string; title: string; intro: string; label: string }> = {
  invite: { hours: 48, path: 'set-password', subject: 'Verify your email - NEXORA HRMS', title: 'Verify your email', intro: 'You were added to NEXORA HRMS. Verify your email and choose a password to activate your account.', label: 'Verify email and set password' },
  verify: { hours: 24, path: 'verify-email', subject: 'Verify your email - NEXORA HRMS', title: 'Confirm your admin account', intro: 'Thanks for creating your company on NEXORA HRMS. Confirm your email address to activate your admin account.', label: 'Verify my email' },
  reset: { hours: 1, path: 'reset-password', subject: 'Reset your password - NEXORA HRMS', title: 'Reset your password', intro: 'We received a request to reset your password.', label: 'Choose a new password' },
};
export async function sendPasswordLink(user: { id: string; email: string }, kind: Kind) {
  const c = COPY[kind];
  const purpose = kind === 'verify' ? 'verify' : 'password';
  const raw = crypto.randomBytes(32).toString('hex');
  await prisma.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null, purpose }, data: { usedAt: new Date() } });
  await prisma.passwordResetToken.create({
    data: { userId: user.id, purpose, tokenHash: crypto.createHash('sha256').update(raw).digest('hex'), expiresAt: new Date(Date.now() + c.hours * 3600e3) },
  });
  const link = `${env.clientUrl.replace(/\/$/, '')}/${c.path}?token=${raw}`;
  const note = `This link is valid for ${c.hours} hour${c.hours > 1 ? 's' : ''}. If you did not request it, you can ignore this email.`;
  await sendMail(user.email, c.subject, `${c.intro}\n\n${c.label}:\n${link}\n\n${note}`, page(c.title, c.intro, link, c.label, note));
  return link;
}

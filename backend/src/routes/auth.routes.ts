import { Request, Response, Router } from 'express';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { limitStore } from '../utils/redis';
import { z } from 'zod';
import { rootPrisma } from '../config/prisma';
import { runAs } from '../config/tenant';
import { env } from '../config/env';
import { AppError, asyncHandler } from '../utils/http';
import { validate } from '../middleware/validate';
import { authenticate } from '../middleware/auth';
import { audit } from '../utils/audit';
import { optStr, pwd } from '../validators/common';
import { mailConfigured, MailError, sendPasswordLink } from '../utils/mail';

const r = Router();
const limiter = rateLimit({ windowMs: env.rateWindow, max: env.authRateMax, standardHeaders: true, legacyHeaders: false, store: limitStore('auth'), passOnStoreError: true, message: { error: 'Too many attempts. Please try again later.' } });
const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const DUMMY_HASH = bcrypt.hashSync('dummy-password', 10);
const COOKIE = 'refresh_token';
const include = { role: true, employee: { select: { id: true, firstName: true, lastName: true, photoUrl: true, departmentId: true } } } as const;

const publicUser = (u: any) => ({
  id: u.id, email: u.email, role: u.role.name, employeeId: u.employee?.id ?? null, departmentId: u.employee?.departmentId ?? null,
  name: u.employee ? `${u.employee.firstName} ${u.employee.lastName}` : u.email, photoUrl: u.employee?.photoUrl ?? null,
  mustChangePassword: u.mustChangePassword,
});
const signAccess = (u: any) => jwt.sign({ sub: u.id, role: u.role.name }, env.accessSecret, { expiresIn: env.accessExpires as any });

async function startSession(req: Request, res: Response, user: any, remember: boolean) {
  const raw = crypto.randomBytes(48).toString('hex');
  const days = remember ? env.refreshRememberDays : env.refreshDays;
  await rootPrisma.session.create({
    data: { userId: user.id, refreshTokenHash: sha(raw), userAgent: req.get('user-agent')?.slice(0, 200), ip: req.ip, expiresAt: new Date(Date.now() + days * 864e5) },
  });
  res.cookie(COOKIE, raw, { httpOnly: true, sameSite: 'lax', secure: env.nodeEnv === 'production', path: '/api/auth', ...(remember ? { maxAge: days * 864e5 } : {}) });
}

r.post('/login', limiter,
  validate(z.object({ email: z.string().email(), password: z.string().min(1), remember: z.boolean().optional(), portal: z.enum(['admin', 'staff']).default('staff') })),
  asyncHandler(async (req, res) => {
    const { email, password, remember, portal } = req.body;
    const user = await rootPrisma.user.findUnique({ where: { email: email.toLowerCase() }, include });
    if (!user) { await bcrypt.compare(password, DUMMY_HASH); throw new AppError(401, 'Invalid email or password'); }
    if (user.lockedUntil && user.lockedUntil > new Date()) throw new AppError(423, 'Account temporarily locked. Try again in a few minutes.');
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      const n = user.failedLogins + 1;
      await rootPrisma.user.update({ where: { id: user.id }, data: n >= 5 ? { failedLogins: 0, lockedUntil: new Date(Date.now() + 15 * 60000) } : { failedLogins: n } });
      throw new AppError(401, 'Invalid email or password');
    }
    if (!user.isActive) throw new AppError(401, 'Invalid email or password');
    if ((portal === 'admin') !== (user.role.name === 'SUPER_ADMIN')) throw new AppError(401, 'Invalid email or password');
    if (!user.emailVerified) throw new AppError(403, 'Email not verified. Use the link sent to your email, or "Forgot password" to get a new one.');
    await rootPrisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } });
    await startSession(req, res, user, !!remember);
    runAs(user.companyId, () => audit(req, 'auth.login', 'User', user.id, undefined, user.id));
    res.json({ accessToken: signAccess(user), user: publicUser(user) });
  }));
const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'AUD', 'CAD', 'SGD'] as const;
const validZone = (z: string) => { try { new Intl.DateTimeFormat('en', { timeZone: z }); return true; } catch { return false; } };
const blank = (v: unknown) => (v === '' || v == null ? undefined : v);
const registerSchema = z.object({
  admin: z.object({
    firstName: z.string().trim().min(1, 'First name is required').max(60), lastName: z.string().trim().min(1, 'Last name is required').max(60),
    email: z.string().trim().toLowerCase().email('Enter a valid email'),
    phone: optStr(20), dateOfBirth: z.preprocess(blank, z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'Invalid date').optional()),
    gender: z.preprocess(blank, z.enum(['MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY']).optional()),
    address: optStr(300), emergencyContactName: optStr(80), emergencyContactPhone: optStr(20),
  }),
  company: z.object({
    name: z.string().trim().min(2, 'Company name is required').max(120), industry: optStr(80),
    email: z.preprocess(blank, z.string().trim().toLowerCase().email('Enter a valid contact email').optional()),
    phone: optStr(20), website: optStr(120), address: optStr(300),
    timezone: z.preprocess(blank, z.string().max(60).refine(validZone, 'Unknown timezone').default('UTC')),
    currency: z.preprocess(blank, z.enum(CURRENCIES).default('INR')),
  }),
  password: pwd,
});

r.post('/register-company', limiter, validate(registerSchema), asyncHandler(async (req, res) => {
  const { admin, company, password } = req.body as z.infer<typeof registerSchema>;
  if (await rootPrisma.user.findUnique({ where: { email: admin.email } }))
    throw new AppError(409, 'An account with this email already exists. Sign in, or request a new verification email if you have not verified it yet.');
  if (await rootPrisma.company.findFirst({ where: { name: { equals: company.name, mode: 'insensitive' } } }))
    throw new AppError(409, 'A company with this name already exists. Use a different name.');

  for (const name of ['SUPER_ADMIN', 'HR_ADMIN', 'MANAGER', 'EMPLOYEE'] as const)
    await rootPrisma.role.upsert({ where: { name }, update: {}, create: { name, description: name.replace('_', ' ') } });
  const role = await rootPrisma.role.findUniqueOrThrow({ where: { name: 'SUPER_ADMIN' } });
  const passwordHash = await bcrypt.hash(password, env.bcryptRounds);
  const year = new Date().getFullYear();

  const { co, user } = await rootPrisma.$transaction(async (tx) => {
    const co = await tx.company.create({ data: { name: company.name } });
    const user = await tx.user.create({ data: { companyId: co.id, email: admin.email, passwordHash, roleId: role.id, emailVerified: false } });
    const emp = await tx.employee.create({
      data: {
        companyId: co.id, employeeCode: 'NX-0001', userId: user.id, firstName: admin.firstName, lastName: admin.lastName, email: admin.email,
        phone: admin.phone ?? null, gender: admin.gender ?? null, address: admin.address ?? null,
        dateOfBirth: admin.dateOfBirth ? new Date(admin.dateOfBirth.slice(0, 10)) : null,
        emergencyContactName: admin.emergencyContactName ?? null, emergencyContactPhone: admin.emergencyContactPhone ?? null,
        joiningDate: new Date(), skills: [],
      },
    });
    await tx.companySetting.create({
      data: {
        companyId: co.id, key: 'company.profile',
        value: { name: company.name, logoUrl: null, industry: company.industry ?? '', email: company.email ?? admin.email, phone: company.phone ?? '', website: company.website ?? '', address: company.address ?? '', timezone: company.timezone, currency: company.currency },
      },
    });
    for (const [name, code, defaultDays, isPaid] of [['Casual Leave', 'CL', 12, true], ['Sick Leave', 'SL', 10, true], ['Paid Leave', 'PL', 15, true], ['Unpaid Leave', 'UL', 0, false]] as const) {
      const t = await tx.leaveType.create({ data: { companyId: co.id, name, code, defaultDays, isPaid } });
      await tx.leaveBalance.create({ data: { companyId: co.id, employeeId: emp.id, leaveTypeId: t.id, year, allocated: defaultDays } });
    }
    return { co, user };
  }, { timeout: 20000 });

  runAs(co.id, () => audit(req, 'company.register', 'Company', co.id, undefined, user.id));

  let emailSent = true; let mailError: string | undefined; let devVerifyLink: string | undefined;
  try {
    const link = await sendPasswordLink(user, 'verify');
    if (!env.isProd && !mailConfigured) devVerifyLink = link;
  } catch (e: any) {
    emailSent = false; mailError = e instanceof MailError ? e.friendly : 'The verification email could not be sent.';
    console.error('Verification mail failed:', e.message);
  }
  res.status(201).json({
    emailSent, mailError, devVerifyLink,
    message: emailSent ? 'Account created. Check your email and click the verification link to activate it.' : 'Account created, but the verification email could not be sent. Use "Resend verification email".',
  });
}));

r.post('/verify-email', limiter, validate(z.object({ token: z.string().min(10) })), asyncHandler(async (req, res) => {
  const t = await rootPrisma.passwordResetToken.findUnique({ where: { tokenHash: sha(req.body.token) } });
  if (!t || t.purpose !== 'verify') throw new AppError(400, 'Verification link is invalid.');
  const user = await rootPrisma.user.findUnique({ where: { id: t.userId } });
  if (!user) throw new AppError(400, 'Verification link is invalid.');
  if (t.usedAt) { if (user.emailVerified) return res.json({ message: 'Email verified. You can sign in.' }); throw new AppError(400, 'Verification link is invalid or expired.'); }
  if (t.expiresAt < new Date()) throw new AppError(400, 'This verification link has expired. Request a new one from the sign-in page.');
  await rootPrisma.$transaction([
    rootPrisma.user.update({ where: { id: user.id }, data: { emailVerified: true } }),
    rootPrisma.passwordResetToken.update({ where: { id: t.id }, data: { usedAt: new Date() } }),
  ]);
  runAs(user.companyId, () => audit(req, 'auth.verify_email', 'User', user.id, undefined, user.id));
  res.json({ message: 'Email verified. You can sign in.' });
}));

r.post('/resend-verification', limiter, validate(z.object({ email: z.string().email() })), asyncHandler(async (req, res) => {
  const user = await rootPrisma.user.findUnique({ where: { email: req.body.email.toLowerCase() }, include: { role: true } });
  const out: Record<string, unknown> = { message: 'If that account is waiting for verification, a new email has been sent.' };
  if (user && user.isActive && !user.emailVerified) {
    try {
      const link = await sendPasswordLink(user, user.role.name === 'SUPER_ADMIN' ? 'verify' : 'invite');
      if (!env.isProd && !mailConfigured) out.devVerifyLink = link;
    } catch (e: any) { console.error('Resend verification failed:', e.message); }
  }
  res.json(out);
}));

r.post('/refresh', asyncHandler(async (req, res) => {
  const raw = req.cookies?.[COOKIE];
  if (!raw) throw new AppError(401, 'No session');
  const s = await rootPrisma.session.findUnique({ where: { refreshTokenHash: sha(raw) }, include: { user: { include } } });
  if (!s || s.revokedAt || s.expiresAt < new Date() || !s.user.isActive) throw new AppError(401, 'Session expired');
  await rootPrisma.session.update({ where: { id: s.id }, data: { revokedAt: new Date() } });
  const remember = s.expiresAt.getTime() - s.createdAt.getTime() > env.refreshDays * 864e5 * 1.5;
  await startSession(req, res, s.user, remember);
  res.json({ accessToken: signAccess(s.user), user: publicUser(s.user) });
}));

r.post('/logout', asyncHandler(async (req, res) => {
  const raw = req.cookies?.[COOKIE];
  if (raw) await rootPrisma.session.updateMany({ where: { refreshTokenHash: sha(raw), revokedAt: null }, data: { revokedAt: new Date() } });
  res.clearCookie(COOKIE, { path: '/api/auth' });
  res.json({ ok: true });
}));

r.post('/forgot-password', limiter, validate(z.object({ email: z.string().email() })),
  asyncHandler(async (req, res) => {
    const user = await rootPrisma.user.findUnique({ where: { email: req.body.email.toLowerCase() }, include: { role: true } });
    if (user && user.isActive) {
      sendPasswordLink(user, user.emailVerified ? 'reset' : user.role.name === 'SUPER_ADMIN' ? 'verify' : 'invite').catch((e) => console.error('Mail failed:', e.message));
    }
    res.json({ message: 'If that email exists, a reset link has been generated.' });
  }));

r.post('/reset-password', limiter, validate(z.object({ token: z.string().min(10), password: pwd })),
  asyncHandler(async (req, res) => {
    const t = await rootPrisma.passwordResetToken.findUnique({ where: { tokenHash: sha(req.body.token) } });
    if (!t || t.purpose !== 'password' || t.usedAt || t.expiresAt < new Date()) throw new AppError(400, 'Reset link is invalid or expired');
    await rootPrisma.$transaction([
      rootPrisma.user.update({ where: { id: t.userId }, data: { passwordHash: await bcrypt.hash(req.body.password, env.bcryptRounds), failedLogins: 0, lockedUntil: null, emailVerified: true, mustChangePassword: false } }),
      rootPrisma.passwordResetToken.update({ where: { id: t.id }, data: { usedAt: new Date() } }),
      rootPrisma.session.updateMany({ where: { userId: t.userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    const owner = await rootPrisma.user.findUniqueOrThrow({ where: { id: t.userId } });
    runAs(owner.companyId, () => audit(req, 'auth.reset_password', 'User', t.userId, undefined, t.userId));
    res.json({ message: 'Password updated. Please sign in.' });
  }));

r.post('/change-password', authenticate, validate(z.object({ currentPassword: z.string().min(1), newPassword: pwd })),
  asyncHandler(async (req, res) => {
    const user = await rootPrisma.user.findUniqueOrThrow({ where: { id: req.auth!.userId }, include });
    if (!(await bcrypt.compare(req.body.currentPassword, user.passwordHash))) throw new AppError(400, 'Current password is incorrect');
    await rootPrisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(req.body.newPassword, env.bcryptRounds), mustChangePassword: false } });
    await rootPrisma.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    await startSession(req, res, user, false);
    audit(req, 'auth.change_password', 'User', user.id);
    res.json({ message: 'Password changed' });
  }));

r.get('/me', authenticate, asyncHandler(async (req, res) => {
  const user = await rootPrisma.user.findUniqueOrThrow({ where: { id: req.auth!.userId }, include });
  res.json({ user: publicUser(user) });
}));

export default r;

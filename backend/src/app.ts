import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import fs from 'fs';
import path from 'path';
import { env } from './config/env';
import { authenticate, HR, requireRole } from './middleware/auth';
import { errorHandler, notFound } from './middleware/error';
import { uploadPath } from './utils/upload';
import { ensureLocal } from './utils/filestore';
import { limitStore } from './utils/redis';
import authRoutes from './routes/auth.routes';
import employeeRoutes from './routes/employees.routes';
import departmentRoutes from './routes/departments.routes';
import settingsRoutes from './routes/settings.routes';
import attendanceRoutes from './routes/attendance.routes';
import leaveRoutes from './routes/leaves.routes';
import payrollRoutes from './routes/payroll.routes';
import taskRoutes from './routes/tasks.routes';
import announcementRoutes from './routes/announcements.routes';
import notificationRoutes from './routes/notifications.routes';
import documentRoutes from './routes/documents.routes';
import recruitmentRoutes from './routes/recruitment.routes';
import performanceRoutes from './routes/performance.routes';
import dashboardRoutes from './routes/dashboard.routes';
import reportRoutes from './routes/reports.routes';
import chatRoutes from './routes/chat.routes';
import billingRoutes from './routes/billing.routes';
import { requireFeature } from './utils/billing';
import { razorpayWebhook } from './routes/billing.webhook';

const app = express();
['employees', 'documents', 'resumes', 'company'].forEach((d) => fs.mkdirSync(uploadPath(d), { recursive: true }));

app.disable('x-powered-by');
if (env.isProd) app.set('trust proxy', 1);
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: { directives: {
    ...helmet.contentSecurityPolicy.getDefaultDirectives(),
    'script-src': ["'self'", 'https://checkout.razorpay.com'],
    'frame-src': ["'self'", 'https://api.razorpay.com', 'https://checkout.razorpay.com'],
    'connect-src': ["'self'", 'https://api.razorpay.com', 'https://lumberjack.razorpay.com', 'https://checkout.razorpay.com'],
    'img-src': ["'self'", 'data:', 'blob:', 'https://*.razorpay.com'],
  } },
}));
app.use(cors({ origin: env.clientUrl, credentials: true }));
app.post('/api/billing/webhook', express.raw({ type: 'application/json', limit: '1mb' }), razorpayWebhook);
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use('/api', rateLimit({ windowMs: env.rateWindow, max: env.rateMax, standardHeaders: true, legacyHeaders: false, store: limitStore('api'), passOnStoreError: true }));

// Restore public images from the database after a redeploy
app.use(['/uploads/employees', '/uploads/company'], (req, _res, next) => {
  ensureLocal(uploadPath(path.basename(req.baseUrl), path.basename(req.path))).then(() => next(), next);
});
app.use('/uploads/employees', express.static(uploadPath('employees'), { index: false, dotfiles: 'deny' }));
app.use('/uploads/company', express.static(uploadPath('company'), { index: false, dotfiles: 'deny' }));

app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.use('/api/auth', authRoutes);
app.use('/api/employees', authenticate, employeeRoutes);
app.use('/api/departments', authenticate, departmentRoutes);
app.use('/api/settings', authenticate, settingsRoutes);
app.use('/api/attendance', authenticate, attendanceRoutes);
app.use('/api/leaves', authenticate, leaveRoutes);
app.use('/api/payroll', authenticate, requireFeature('payroll'), payrollRoutes);
app.use('/api/tasks', authenticate, requireFeature('tasks'), taskRoutes);
app.use('/api/announcements', authenticate, announcementRoutes);
app.use('/api/notifications', authenticate, notificationRoutes);
app.use('/api/documents', authenticate, requireFeature('documents'), documentRoutes);
app.use('/api/recruitment', authenticate, requireFeature('recruitment'), requireRole(...HR), recruitmentRoutes);
app.use('/api/performance', authenticate, requireFeature('performance'), performanceRoutes);
app.use('/api/dashboard', authenticate, dashboardRoutes);
app.use('/api/chat', authenticate, requireFeature('chat'), chatRoutes);
app.use('/api/billing', authenticate, billingRoutes);
app.use('/api/reports', authenticate, requireFeature('reports'), reportRoutes);

const webDist = path.resolve(env.root, 'frontend/dist');
if (fs.existsSync(path.join(webDist, 'index.html'))) {
  app.use(express.static(webDist, { index: false, maxAge: '1h' }));
  app.get(/^\/(?!api\/|uploads\/).*/, (_req, res) => res.sendFile(path.join(webDist, 'index.html')));
}

app.use(notFound);
app.use(errorHandler);
export default app;

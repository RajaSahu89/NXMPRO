import { Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import { validate } from '../middleware/validate';
import { HR, requireRole } from '../middleware/auth';
import { AppError, asyncHandler } from '../utils/http';

const r = Router();
const ROOM = 'general';
const clients = new Map<string, Set<Response>>();
const isHr = (role: string) => HR.includes(role);

function publish(event: object, userIds?: string[]) {
  const line = `data: ${JSON.stringify(event)}\n\n`;
  for (const id of userIds ? new Set(userIds) : clients.keys()) clients.get(id)?.forEach((res) => res.write(line));
}
const audience = (m: { senderId: string; recipientId: string | null }) => (m.recipientId ? [m.senderId, m.recipientId] : undefined);

r.get('/stream', (req, res) => {
  const id = req.auth!.userId;
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write(': connected\n\n');
  if (!clients.has(id)) clients.set(id, new Set());
  clients.get(id)!.add(res);
  const beat = setInterval(() => res.write(': ping\n\n'), 25000);
  const expire = setTimeout(() => res.end(), 10 * 60 * 1000);
  res.on('close', () => {
    clearInterval(beat); clearTimeout(expire);
    clients.get(id)?.delete(res);
    if (!clients.get(id)?.size) clients.delete(id);
  });
});
r.get('/people', asyncHandler(async (req, res) => {
  const [users, mutes] = await Promise.all([
    prisma.user.findMany({ where: { isActive: true }, select: { id: true, email: true, role: { select: { name: true } }, employee: { select: { firstName: true, lastName: true, photoUrl: true } } } }),
    prisma.chatMute.findMany(),
  ]);
  const muted = new Set(mutes.map((m) => m.userId));
  res.json(users.map((u) => ({
    id: u.id, role: u.role.name, muted: muted.has(u.id), photoUrl: u.employee?.photoUrl ?? null,
    name: u.employee ? `${u.employee.firstName} ${u.employee.lastName}` : u.email,
  })).sort((a, b) => a.name.localeCompare(b.name)));
}));

r.get('/messages/:room', asyncHandler(async (req, res) => {
  const me = req.auth!.userId, other = req.params.room;
  const where = other === ROOM ? { recipientId: null } : { OR: [{ senderId: me, recipientId: other }, { senderId: other, recipientId: me }] };
  const rows = await prisma.chatMessage.findMany({ where, orderBy: { createdAt: 'desc' }, take: 100 });
  res.json(rows.reverse());
}));

r.post('/messages/:room', validate(z.object({ body: z.string().trim().min(1).max(2000) })), asyncHandler(async (req, res) => {
  const me = req.auth!.userId, room = req.params.room;
  if (await prisma.chatMute.findUnique({ where: { userId: me } })) throw new AppError(403, 'HR has muted you in chat');
  const recipientId = room === ROOM ? null : room;
  if (recipientId && !(await prisma.user.findFirst({ where: { id: recipientId, isActive: true } }))) throw new AppError(404, 'This person is not available');
  const message = await prisma.chatMessage.create({ data: { senderId: me, recipientId, body: req.body.body } });
  publish({ type: 'message', message }, audience(message));
  res.status(201).json(message);
}));

r.delete('/messages/:id', asyncHandler(async (req, res) => {
  const m = await prisma.chatMessage.findUniqueOrThrow({ where: { id: req.params.id } });
  const mine = m.senderId === req.auth!.userId;
  if (!mine && !(isHr(req.auth!.role) && !m.recipientId)) throw new AppError(403, 'You cannot delete this message');
  await prisma.chatMessage.delete({ where: { id: m.id } });
  publish({ type: 'delete', id: m.id }, audience(m));
  res.json({ ok: true });
}));
r.delete('/room', requireRole(...HR), asyncHandler(async (_req, res) => {
  await prisma.chatMessage.deleteMany({ where: { recipientId: null } });
  publish({ type: 'clear' });
  res.json({ ok: true });
}));
r.put('/mute/:userId', requireRole(...HR), validate(z.object({ muted: z.boolean() })), asyncHandler(async (req, res) => {
  const userId = req.params.userId;
  const target = await prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { role: true } });
  if (isHr(target.role.name)) throw new AppError(403, 'HR and admins cannot be muted');
  if (req.body.muted) await prisma.chatMute.upsert({ where: { userId }, update: {}, create: { userId } });
  else await prisma.chatMute.deleteMany({ where: { userId } });
  publish({ type: 'people' });
  res.json({ ok: true });
}));
export default r;

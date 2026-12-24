import { Request } from 'express';
import { prisma } from '../config/prisma';
export function audit(req: Request, action: string, entity: string, entityId?: string, metadata?: any, userId?: string) {
  prisma.auditLog
    .create({ data: { userId: userId ?? req.auth?.userId, action, entity, entityId, metadata, ip: req.ip, userAgent: req.headers['user-agent']?.slice(0, 200) } })
    .catch(() => {});
}

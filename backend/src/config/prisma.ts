import { PrismaClient } from '@prisma/client';
import { tenantExtension } from './tenant';

export const rootPrisma = new PrismaClient();
export const prisma = rootPrisma.$extends(tenantExtension);

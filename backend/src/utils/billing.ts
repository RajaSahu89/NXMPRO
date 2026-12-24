import { NextFunction, Request, Response } from 'express';
import { prisma } from '../config/prisma';
import { FeatureKey, planByCode } from '../config/plans';
import { AppError } from './http';
import { getSetting } from './employees';

export interface Subscription { planCode: string; cycle: 'MONTHLY' | 'YEARLY'; startedAt?: string; expiresAt?: string; expired?: boolean }
export const getSubscription = async (): Promise<Subscription> => {
  const sub = await getSetting<Subscription>('billing.subscription', { planCode: 'STARTER', cycle: 'MONTHLY' });
  if (sub.expiresAt && new Date(sub.expiresAt) < new Date()) return { planCode: 'STARTER', cycle: 'MONTHLY', expired: true, expiresAt: sub.expiresAt };
  return sub;
};
export const currentPlan = async () => planByCode((await getSubscription()).planCode);

export const requireFeature = (f: FeatureKey) => async (_req: Request, _res: Response, next: NextFunction) => {
  try {
    const plan = await currentPlan();
    if (!plan.features.includes(f)) return next(new AppError(402, `Your ${plan.name} plan does not include this feature. Upgrade to use it.`));
    next();
  } catch (e) { next(e); }
};

export const enforceEmployeeLimit = async (_req: Request, _res: Response, next: NextFunction) => {
  try {
    const plan = await currentPlan();
    if (plan.employeeLimit === null) return next();
    const used = await prisma.employee.count({ where: { employmentStatus: { in: ['ACTIVE', 'ON_LEAVE'] } } });
    if (used >= plan.employeeLimit) return next(new AppError(402, `The ${plan.name} plan allows up to ${plan.employeeLimit} employees. Upgrade to add more.`));
    next();
  } catch (e) { next(e); }
};

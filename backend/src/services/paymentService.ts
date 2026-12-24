import { companyId } from '../config/tenant';
import { prisma } from '../config/prisma';
import { planByCode } from '../config/plans';
import { RzpPayment } from './razorpay';
import { notifyUsers } from '../utils/notify';
import { Subscription } from '../utils/billing';

const addPeriod = (from: Date, cycle: string) => {
  const d = new Date(from);
  if (cycle === 'YEARLY') d.setUTCFullYear(d.getUTCFullYear() + 1); else d.setUTCMonth(d.getUTCMonth() + 1);
  return d;
};
export async function activatePayment(orderId: string, rzp: Pick<RzpPayment, 'id' | 'method'>) {
  const result = await prisma.$transaction(async (tx) => {
    const flipped = await tx.payment.updateMany({
      where: { razorpayOrderId: orderId, status: 'CREATED' },
      data: { status: 'PAID', razorpayPaymentId: rzp.id, method: rzp.method ?? null, paidAt: new Date(), failureReason: null },
    });
    const pay = await tx.payment.findUnique({ where: { razorpayOrderId: orderId } });
    if (!pay) return null;
    if (flipped.count === 1) {
      const now = new Date();
      const cur = (await tx.companySetting.findFirst({ where: { key: 'billing.subscription' } }))?.value as Subscription | undefined;
      const curEnd = cur?.expiresAt ? new Date(cur.expiresAt) : null;
      const stillRunning = cur?.planCode === pay.planCode && cur?.cycle === pay.cycle && !!curEnd && curEnd > now;
      const base = stillRunning ? curEnd! : now;
      const value = { planCode: pay.planCode, cycle: pay.cycle, startedAt: now.toISOString(), expiresAt: addPeriod(base, pay.cycle).toISOString() };
      await tx.companySetting.upsert({ where: { companyId_key: { companyId: companyId(), key: 'billing.subscription' } }, update: { value }, create: { key: 'billing.subscription', value } });
    }
    return { pay, activated: flipped.count === 1 };
  });
  if (result?.activated && result.pay.createdById) {
    notifyUsers([result.pay.createdById], 'SYSTEM', 'Payment successful', `Your ${planByCode(result.pay.planCode).name} plan is now active.`, '/pricing').catch(() => {});
  }
  return result?.pay ?? null;
}

export const recordFailure = (orderId: string, reason?: string) =>
  prisma.payment.updateMany({ where: { razorpayOrderId: orderId, status: 'CREATED' }, data: { failureReason: reason?.slice(0, 250) } });

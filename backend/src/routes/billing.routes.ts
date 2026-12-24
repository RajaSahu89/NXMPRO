import { companyId } from '../config/tenant';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import { PLANS, planByCode } from '../config/plans';
import { AppError, asyncHandler } from '../utils/http';
import { validate } from '../middleware/validate';
import { requireRole } from '../middleware/auth';
import { audit } from '../utils/audit';
import { getSubscription } from '../utils/billing';
import { createOrder, fetchPayment, razorpayConfigured, verifyCheckoutSignature } from '../services/razorpay';
import { activatePayment } from '../services/paymentService';

const r = Router();
const used = () => prisma.employee.count({ where: { employmentStatus: { in: ['ACTIVE', 'ON_LEAVE'] } } });

r.get('/', asyncHandler(async (_req, res) => {
  const sub = await getSubscription();
  res.json({ plans: PLANS, subscription: sub, plan: planByCode(sub.planCode), usage: { employees: await used() }, paymentsEnabled: razorpayConfigured() });
}));

r.get('/payments', requireRole('SUPER_ADMIN'), asyncHandler(async (_req, res) => {
  const rows = await prisma.payment.findMany({
    where: { status: 'PAID' }, orderBy: { paidAt: 'desc' }, take: 50,
    select: { id: true, razorpayOrderId: true, razorpayPaymentId: true, planCode: true, cycle: true, amount: true, currency: true, method: true, paidAt: true },
  });
  res.json({ payments: rows });
}));
r.post('/checkout', requireRole('SUPER_ADMIN'), validate(z.object({ planCode: z.string(), cycle: z.enum(['MONTHLY', 'YEARLY']) })), asyncHandler(async (req, res) => {
  const plan = PLANS.find((p) => p.code === req.body.planCode);
  if (!plan) throw new AppError(400, 'Unknown plan');
  const price = req.body.cycle === 'YEARLY' ? plan.yearlyPrice : plan.monthlyPrice;
  if (price <= 0) throw new AppError(400, 'This plan is free. No payment needed.');
  const count = await used();
  if (plan.employeeLimit !== null && count > plan.employeeLimit) throw new AppError(409, `You have ${count} active employees, more than the ${plan.name} limit of ${plan.employeeLimit}. Deactivate some first.`);

  const amount = price * 100; // paise
  const order = await createOrder(amount, `nx_${Date.now()}`, { planCode: plan.code, cycle: req.body.cycle, userId: req.auth!.userId });
  await prisma.payment.create({ data: { razorpayOrderId: order.id, planCode: plan.code, cycle: req.body.cycle, amount, currency: order.currency, createdById: req.auth!.userId } });
  audit(req, 'billing.checkout_started', 'Payment', order.id, { planCode: plan.code, cycle: req.body.cycle, amount });
  res.json({ orderId: order.id, amount, currency: order.currency, keyId: env.razorpayKeyId, planName: plan.name });
}));
const verifySchema = z.object({ razorpay_order_id: z.string().min(1), razorpay_payment_id: z.string().min(1), razorpay_signature: z.string().min(1) });
r.post('/verify', requireRole('SUPER_ADMIN'), validate(verifySchema), asyncHandler(async (req, res) => {
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body;
  const pay = await prisma.payment.findUnique({ where: { razorpayOrderId: orderId } });
  if (!pay || pay.createdById !== req.auth!.userId) throw new AppError(404, 'Payment order not found');
  if (pay.status === 'PAID') return res.json({ status: 'PAID', subscription: await getSubscription() });

  if (!verifyCheckoutSignature(orderId, paymentId, signature)) {
    audit(req, 'billing.signature_mismatch', 'Payment', orderId, { paymentId });
    throw new AppError(400, 'Payment verification failed. If money was deducted it will be refunded automatically by Razorpay.');
  }
  const rzp = await fetchPayment(paymentId);
  if (rzp.order_id !== orderId || rzp.amount !== pay.amount || rzp.currency !== pay.currency) {
    audit(req, 'billing.amount_mismatch', 'Payment', orderId, { paymentId });
    throw new AppError(400, 'Payment details do not match the order.');
  }
  if (rzp.status !== 'captured') {
    return res.status(202).json({ status: 'PENDING', message: 'Payment received and is being confirmed. Your plan will activate in a moment.' });
  }
  await activatePayment(orderId, rzp);
  audit(req, 'billing.payment_verified', 'Payment', orderId, { paymentId, planCode: pay.planCode, cycle: pay.cycle });
  res.json({ status: 'PAID', subscription: await getSubscription() });
}));
r.put('/subscription', requireRole('SUPER_ADMIN'), validate(z.object({ planCode: z.string(), cycle: z.enum(['MONTHLY', 'YEARLY']) })), asyncHandler(async (req, res) => {
  const plan = PLANS.find((p) => p.code === req.body.planCode);
  if (!plan) throw new AppError(400, 'Unknown plan');
  if (plan.monthlyPrice > 0) throw new AppError(402, 'Payment is required for this plan. Use checkout.');
  const count = await used();
  if (plan.employeeLimit !== null && count > plan.employeeLimit) throw new AppError(409, `You have ${count} active employees, more than the ${plan.name} limit of ${plan.employeeLimit}. Deactivate some first.`);
  const value = { planCode: plan.code, cycle: req.body.cycle, startedAt: new Date().toISOString() };
  await prisma.companySetting.upsert({ where: { companyId_key: { companyId: companyId(), key: 'billing.subscription' } }, update: { value }, create: { key: 'billing.subscription', value } });
  audit(req, 'billing.change_plan', 'Subscription', undefined, value);
  res.json({ subscription: value, plan });
}));
export default r;

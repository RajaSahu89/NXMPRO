import { Request, Response } from 'express';
import { rootPrisma } from '../config/prisma';
import { runAs } from '../config/tenant';
import { verifyWebhookSignature } from '../services/razorpay';
import { activatePayment, recordFailure } from '../services/paymentService';

export async function razorpayWebhook(req: Request, res: Response) {
  const sig = req.headers['x-razorpay-signature'];
  const raw = req.body as Buffer;
  if (typeof sig !== 'string' || !Buffer.isBuffer(raw) || !verifyWebhookSignature(raw, sig)) return res.status(400).json({ error: 'Invalid signature' });
  try {
    const evt = JSON.parse(raw.toString('utf8'));
    const p = evt?.payload?.payment?.entity;
    const orderId: string | undefined = p?.order_id ?? evt?.payload?.order?.entity?.id;
    if (orderId && (evt.event === 'payment.captured' || evt.event === 'order.paid')) {
      const pay = await rootPrisma.payment.findUnique({ where: { razorpayOrderId: orderId } });
      if (pay && p && p.status === 'captured' && p.amount === pay.amount && p.currency === pay.currency) await runAs(pay.companyId, async () => { await activatePayment(orderId, { id: p.id, method: p.method }); });
    } else if (orderId && evt.event === 'payment.failed') {
      const pay = await rootPrisma.payment.findUnique({ where: { razorpayOrderId: orderId } });
      if (pay) await runAs(pay.companyId, async () => { await recordFailure(orderId, p?.error_description); });
    }
    res.json({ ok: true });
  } catch (e) {
    console.error('Razorpay webhook error', e);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
}

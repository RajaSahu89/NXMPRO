import crypto from 'crypto';
import { env } from '../config/env';
import { AppError } from '../utils/http';

const API = 'https://api.razorpay.com/v1';

export const razorpayConfigured = () => !!(env.razorpayKeyId && env.razorpayKeySecret);

const call = async <T>(path: string, init?: RequestInit): Promise<T> => {
  if (!razorpayConfigured()) throw new AppError(503, 'Online payments are not configured yet. Ask the administrator to set the Razorpay keys.');
  if (!env.isProd && env.razorpayKeyId.startsWith('rzp_live_')) throw new AppError(503, 'Live Razorpay keys are blocked in development. Use rzp_test_ keys.');
  const auth = Buffer.from(`${env.razorpayKeyId}:${env.razorpayKeySecret}`).toString('base64');
  const res = await fetch(`${API}${path}`, { ...init, headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' } });
  const body: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error('Razorpay error', res.status, body?.error);
    throw new AppError(502, body?.error?.description || 'Payment gateway error. Please try again.');
  }
  return body as T;
};

export interface RzpOrder { id: string; amount: number; currency: string; status: string }
export interface RzpPayment { id: string; order_id: string; amount: number; currency: string; status: string; method?: string; error_description?: string }

export const createOrder = (amountPaise: number, receipt: string, notes: Record<string, string>) =>
  call<RzpOrder>('/orders', { method: 'POST', body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt, notes }) });

export const fetchPayment = (paymentId: string) => call<RzpPayment>(`/payments/${encodeURIComponent(paymentId)}`);

const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a, 'utf8'), y = Buffer.from(b, 'utf8');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const hmac = (secret: string, data: string | Buffer) => crypto.createHmac('sha256', secret).update(data).digest('hex');
export const verifyCheckoutSignature = (orderId: string, paymentId: string, signature: string) =>
  !!env.razorpayKeySecret && safeEqual(hmac(env.razorpayKeySecret, `${orderId}|${paymentId}`), signature);
export const verifyWebhookSignature = (rawBody: Buffer, signature: string) =>
  !!env.razorpayWebhookSecret && safeEqual(hmac(env.razorpayWebhookSecret, rawBody), signature);

import { useState } from 'react';
import { Check, PauseCircle } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { Plan, useBilling } from '../contexts/BillingContext';
import { api, errMsg } from '../services/api';
import { useApi } from '../hooks/useApi';
import { Badge, Card, ConfirmModal, PageHeader, Skeleton, cn } from '../components/ui';

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
type Cycle = 'MONTHLY' | 'YEARLY';

declare global { interface Window { Razorpay?: any } }
const loadRazorpay = () => new Promise<boolean>((resolve) => {
  if (window.Razorpay) return resolve(true);
  const s = document.createElement('script');
  s.src = 'https://checkout.razorpay.com/v1/checkout.js';
  s.onload = () => resolve(true); s.onerror = () => resolve(false);
  document.body.appendChild(s);
});
const fmtDate = (d?: string | null) => d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

export default function Pricing() {
  const { user } = useAuth();
  const { toast } = useToast();
  const { billing, reload } = useBilling();
  const [cycle, setCycle] = useState<Cycle>('MONTHLY');
  const [pick, setPick] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  const canChange = user!.role === 'SUPER_ADMIN';
  const { data: history, reload: reloadHistory } = useApi<{ payments: any[] }>(canChange ? '/billing/payments' : null);

  if (!billing) return <><PageHeader title="Plans & Billing" /><Skeleton className="h-96" /></>;
  const cur = billing.subscription;
  const limit = billing.plan.employeeLimit;
  const planName = (c: string) => billing.plans.find((p) => p.code === c)?.name ?? c;

  const change = async () => {
    const plan = pick!;
    const price = cycle === 'YEARLY' ? plan.yearlyPrice : plan.monthlyPrice;
    try {
      if (price === 0) { 
        await api.put('/billing/subscription', { planCode: plan.code, cycle });
        toast('success', `You are now on the ${plan.name} plan`); reload(); return;
      }
      if (!billing.paymentsEnabled) { toast('error', 'Online payments are not set up yet. Please contact the administrator.'); return; }
      setBusy(true);
      if (!(await loadRazorpay())) { toast('error', 'Could not load the payment window. Check your internet and try again.'); setBusy(false); return; }
      const { data: o } = await api.post('/billing/checkout', { planCode: plan.code, cycle });
      const rzp = new window.Razorpay({
        key: o.keyId, order_id: o.orderId, amount: o.amount, currency: o.currency,
        name: 'NEXORA HRMS', description: `${o.planName} plan (${cycle === 'YEARLY' ? 'yearly' : 'monthly'})`,
        prefill: { email: user!.email },
        theme: { color: '#e63946' },
        handler: async (resp: any) => {
          try {
            const { data } = await api.post('/billing/verify', resp);
            toast(data.status === 'PAID' ? 'success' : 'info', data.status === 'PAID' ? `Payment verified. You are now on the ${plan.name} plan` : data.message);
          } catch (e) { toast('error', errMsg(e)); }
          finally { setBusy(false); reload(); reloadHistory(); }
        },
        modal: { ondismiss: () => setBusy(false) },
      });
      rzp.on('payment.failed', (f: any) => { toast('error', f?.error?.description || 'Payment failed. You have not been charged.'); setBusy(false); });
      rzp.open();
    } catch (e) { toast('error', errMsg(e)); setBusy(false); }
  };

  return (
    <>
      <PageHeader title="Plans & Billing" subtitle="Pick the plan that fits your team. Change it any time." />
      <Card className="mb-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><div className="text-xs text-muted">Current plan</div><div className="text-lg font-extrabold">{billing.plan.name} <span className="text-sm font-semibold text-muted">({cur.cycle === 'YEARLY' ? 'yearly' : 'monthly'})</span></div>
            {cur.expiresAt && <div className={cn('text-xs', cur.expired ? 'text-accent font-semibold' : 'text-muted')}>{cur.expired ? `Your paid plan expired on ${fmtDate(cur.expiresAt)}. Renew to unlock features.` : `Renews / expires on ${fmtDate(cur.expiresAt)}`}</div>}</div>
          <div className="min-w-[14rem] flex-1 max-w-sm">
            <div className="flex justify-between text-xs text-muted mb-1"><span>Employees</span><span>{billing.usage.employees} / {limit ?? 'Unlimited'}</span></div>
            <div className="h-2 rounded-full bg-primary/25 overflow-hidden"><div className="h-full bg-primary" style={{ width: `${limit ? Math.min(100, (billing.usage.employees / limit) * 100) : 8}%` }} /></div>
          </div>
        </div>
      </Card>

      <div className="inline-flex rounded-2xl p-1 glass mb-5" role="group" aria-label="Billing cycle">
        {(['MONTHLY', 'YEARLY'] as Cycle[]).map((c) => (
          <button key={c} onClick={() => setCycle(c)} aria-pressed={cycle === c} className={cn('rounded-xl px-4 py-2 text-sm font-semibold transition', cycle === c ? 'bg-primary text-[#101820]' : 'text-muted')}>
            {c === 'MONTHLY' ? 'Monthly' : 'Yearly'}{c === 'YEARLY' && <span className="ml-2 text-xs font-bold text-accent">2 months free</span>}
          </button>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {billing.plans.map((p) => {
          const isCur = cur.planCode === p.code, same = isCur && cur.cycle === cycle;
          const price = cycle === 'MONTHLY' ? p.monthlyPrice : p.yearlyPrice;
          const saved = p.monthlyPrice * 12 - p.yearlyPrice;
          return (
            <div key={p.code} className={cn('glass p-5 flex flex-col', p.code === 'PRO' && 'ring-2 ring-primary', isCur && 'ring-2 ring-accent')}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-lg font-extrabold">{p.name}</h3>
                {isCur ? <Badge value="CURRENT" tone="red" /> : p.code === 'PRO' ? <Badge value="MOST_POPULAR" tone="blue" /> : null}
              </div>
              <p className="text-sm text-muted">{p.tagline}</p>
              <div className="mt-4">
                <span className="text-3xl font-black">{price === 0 ? 'Free' : inr(price)}</span>
                {price > 0 && <span className="text-sm text-muted"> /{cycle === 'MONTHLY' ? 'month' : 'year'}</span>}
                <div className="text-xs text-muted h-4 mt-1">{price > 0 && cycle === 'YEARLY' ? `${inr(Math.round(price / 12))}/month, save ${inr(saved)}` : ''}</div>
              </div>
              <div className="text-sm font-semibold mt-3">{p.employeeLimit ? `Up to ${p.employeeLimit} employees` : 'Unlimited employees'}</div>
              <ul className="mt-3 space-y-2 text-sm flex-1">
                {p.highlights.map((h) => {
                  const hold = h.startsWith('Hold payroll');
                  return <li key={h} className={cn('flex gap-2', hold && 'font-semibold')}>{hold ? <PauseCircle className="w-4 h-4 mt-0.5 shrink-0 text-accent" /> : <Check className="w-4 h-4 mt-0.5 shrink-0 text-sky-600" />}<span>{h}</span></li>;
                })}
              </ul>
              <button disabled={!canChange || same || busy} onClick={() => setPick(p)} className={cn('btn mt-5 w-full', isCur ? 'btn-ghost' : 'btn-primary')}>
                {same ? 'Current plan' : !canChange ? 'Ask a Super Admin' : isCur ? `Switch to ${cycle === 'YEARLY' ? 'yearly' : 'monthly'}` : `Choose ${p.name}`}
              </button>
            </div>
          );
        })}
      </div>
      <p className="text-xs text-muted mt-4">Yearly billing costs 10 months. Prices are in INR. Only a Super Admin can change the plan.</p>

      {canChange && !!history?.payments.length && (
        <Card className="mt-6">
          <h3 className="font-extrabold mb-3">Payment history</h3>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead><tr><th className="th">Date</th><th className="th">Plan</th><th className="th">Amount</th><th className="th">Method</th><th className="th">Payment ID</th></tr></thead>
              <tbody>{history.payments.map((p) => (
                <tr key={p.id}><td className="td">{fmtDate(p.paidAt)}</td><td className="td">{planName(p.planCode)} ({p.cycle === 'YEARLY' ? 'yearly' : 'monthly'})</td><td className="td">{inr(p.amount / 100)}</td><td className="td capitalize">{p.method ?? '-'}</td><td className="td font-mono text-xs">{p.razorpayPaymentId}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </Card>
      )}

      <ConfirmModal open={!!pick} title={`Switch to ${pick?.name}`} confirmLabel={pick && (cycle === 'YEARLY' ? pick.yearlyPrice : pick.monthlyPrice) > 0 ? 'Pay' : 'Confirm plan'}
        message={pick ? `${pick.name} costs ${cycle === 'YEARLY' ? `${inr(pick.yearlyPrice)} for 1 year` : `${inr(pick.monthlyPrice)} for 1 month`}, paid securely through Razorpay (UPI, cards, netbanking, wallets). The plan changes only after the payment is verified.` : ''}
        onConfirm={change} onClose={() => setPick(null)} />
    </>
  );
}

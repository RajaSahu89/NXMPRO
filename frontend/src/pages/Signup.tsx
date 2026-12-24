import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CheckCircle2, MailCheck, XCircle } from 'lucide-react';
import AuthLayout from '../layouts/AuthLayout';
import { Button } from '../components/ui';
import { api, errMsg } from '../services/api';

const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'AUD', 'CAD', 'SGD'];
const browserZone = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } })();
const zones: string[] = (() => { try { return (Intl as any).supportedValuesOf('timeZone'); } catch { return ['UTC']; } })();

const schema = z.object({
  firstName: z.string().trim().min(1, 'First name is required'), lastName: z.string().trim().min(1, 'Last name is required'),
  email: z.string().trim().min(1, 'Email is required').email('Enter a valid email'),
  phone: z.string().optional(), dateOfBirth: z.string().optional(), gender: z.string().optional(), address: z.string().optional(),
  emergencyContactName: z.string().optional(), emergencyContactPhone: z.string().optional(),
  companyName: z.string().trim().min(2, 'Company name is required'), industry: z.string().optional(),
  companyEmail: z.string().trim().email('Enter a valid contact email').or(z.literal('')).optional(),
  companyPhone: z.string().optional(), website: z.string().optional(), companyAddress: z.string().optional(),
  timezone: z.string().min(1, 'Timezone is required'), currency: z.string().min(1),
  password: z.string().min(8, 'At least 8 characters').regex(/[a-z]/, 'Add a lowercase letter').regex(/[A-Z]/, 'Add an uppercase letter').regex(/[0-9]/, 'Add a number'),
  confirm: z.string().min(1, 'Confirm your password'),
}).refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Passwords do not match' });
type Form = z.infer<typeof schema>;

const STEP1: (keyof Form)[] = ['firstName', 'lastName', 'email', 'phone', 'dateOfBirth', 'gender', 'address', 'emergencyContactName', 'emergencyContactPhone'];

function Field({ id, label, error, children, full }: { id: string; label: string; error?: string; children: React.ReactNode; full?: boolean }) {
  return <div className={full ? 'sm:col-span-2' : ''}><label htmlFor={id} className="block text-xs font-semibold text-muted mb-1">{label}</label>{children}{error && <p className="text-xs text-accent mt-1">{error}</p>}</div>;
}

export function Signup() {
  const [step, setStep] = useState<1 | 2>(1);
  const [err, setErr] = useState('');
  const [done, setDone] = useState<{ email: string; emailSent: boolean; mailError?: string; devLink?: string } | null>(null);
  const [resent, setResent] = useState('');
  const [resending, setResending] = useState(false);
  const { register, handleSubmit, trigger, getValues, setValue, formState: { errors, isSubmitting } } =
    useForm<Form>({ resolver: zodResolver(schema), defaultValues: { timezone: browserZone, currency: 'INR', gender: '' } });
  const e = (k: keyof Form) => errors[k]?.message as string | undefined;
  const cls = (k: keyof Form) => `input ${errors[k] ? 'err' : ''}`;

  const next = async () => {
    if (!(await trigger(STEP1))) return;
    if (!getValues('companyEmail')) setValue('companyEmail', getValues('email'));
    setStep(2);
  };

  const submit = handleSubmit(async (v) => {
    setErr('');
    try {
      const r = await api.post('/auth/register-company', {
        admin: { firstName: v.firstName, lastName: v.lastName, email: v.email, phone: v.phone, dateOfBirth: v.dateOfBirth, gender: v.gender, address: v.address, emergencyContactName: v.emergencyContactName, emergencyContactPhone: v.emergencyContactPhone },
        company: { name: v.companyName, industry: v.industry, email: v.companyEmail, phone: v.companyPhone, website: v.website, address: v.companyAddress, timezone: v.timezone, currency: v.currency },
        password: v.password,
      });
      if (r.data.devVerifyLink) console.info('Dev verification link:', r.data.devVerifyLink);
      setDone({ email: v.email, emailSent: r.data.emailSent, mailError: r.data.mailError, devLink: r.data.devVerifyLink });
    } catch (x: any) {
      const m = errMsg(x); setErr(m);
      if (/email|first name|last name/i.test(m) && !/company/i.test(m)) setStep(1);
    }
  }, () => { if (STEP1.some((k) => errors[k])) setStep(1); });

  const resend = async () => {
    if (!done) return; setResending(true); setResent('');
    try { const r = await api.post('/auth/resend-verification', { email: done.email }); setResent(r.data.message); if (r.data.devVerifyLink) setDone({ ...done, devLink: r.data.devVerifyLink }); }
    catch (x) { setResent(errMsg(x)); } finally { setResending(false); }
  };

  if (done) {
    return (
      <AuthLayout title={done.emailSent ? 'Check your email' : 'Account created'} subtitle="One more step to activate your admin account">
        <div className="text-sm space-y-3">
          <div className="flex items-start gap-3"><MailCheck className="w-6 h-6 text-accent shrink-0" />
            <p>{done.emailSent ? <>We sent a verification link to <b>{done.email}</b>. Open it to activate your account, then sign in. Check spam if you do not see it.</>
              : <>Your account was created, but the verification email could not be sent.{done.mailError && <span className="block text-accent mt-1">{done.mailError}</span>}</>}</p></div>
          {done.devLink && <p className="text-xs text-muted break-all">Development mode (no mail server set up): <a className="underline" href={done.devLink}>open verification link</a></p>}
          <Button type="button" variant="ghost" loading={resending} onClick={resend} className="w-full">Resend verification email</Button>
          {resent && <p className="text-emerald-600 dark:text-emerald-300 font-medium">{resent}</p>}
          <Link to="/admin/login" className="btn btn-primary w-full">Go to admin sign in</Link>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout wide title="Create admin account" subtitle={step === 1 ? 'Step 1 of 2 - Your details' : 'Step 2 of 2 - Company and password'}>
      <div className="flex gap-2 mb-5" aria-hidden><div className="h-1.5 flex-1 rounded-full bg-accent" /><div className={`h-1.5 flex-1 rounded-full ${step === 2 ? 'bg-accent' : 'bg-slate-500/25'}`} /></div>
      <form noValidate onSubmit={submit} className="space-y-4">
        <div className={`grid sm:grid-cols-2 gap-3 ${step === 1 ? '' : 'hidden'}`}>
          <Field id="firstName" label="First name" error={e('firstName')}><input id="firstName" autoComplete="given-name" className={cls('firstName')} {...register('firstName')} /></Field>
          <Field id="lastName" label="Last name" error={e('lastName')}><input id="lastName" autoComplete="family-name" className={cls('lastName')} {...register('lastName')} /></Field>
          <Field id="email" label="Email (used to sign in)" error={e('email')}><input id="email" type="email" autoComplete="email" className={cls('email')} {...register('email')} /></Field>
          <Field id="phone" label="Phone" error={e('phone')}><input id="phone" type="tel" autoComplete="tel" className="input" {...register('phone')} /></Field>
          <Field id="dateOfBirth" label="Date of birth"><input id="dateOfBirth" type="date" className="input" {...register('dateOfBirth')} /></Field>
          <Field id="gender" label="Gender"><select id="gender" className="input" {...register('gender')}><option value="">Select...</option><option value="MALE">Male</option><option value="FEMALE">Female</option><option value="OTHER">Other</option><option value="PREFER_NOT_TO_SAY">Prefer not to say</option></select></Field>
          <Field id="address" label="Address" full><textarea id="address" rows={3} className="input" {...register('address')} /></Field>
          <Field id="emergencyContactName" label="Emergency contact name"><input id="emergencyContactName" className="input" {...register('emergencyContactName')} /></Field>
          <Field id="emergencyContactPhone" label="Emergency contact phone"><input id="emergencyContactPhone" type="tel" className="input" {...register('emergencyContactPhone')} /></Field>
        </div>

        <div className={`grid sm:grid-cols-2 gap-3 ${step === 2 ? '' : 'hidden'}`}>
          <Field id="companyName" label="Company name" error={e('companyName')}><input id="companyName" autoComplete="organization" className={cls('companyName')} {...register('companyName')} /></Field>
          <Field id="industry" label="Industry"><input id="industry" className="input" {...register('industry')} /></Field>
          <Field id="companyEmail" label="Contact email" error={e('companyEmail')}><input id="companyEmail" type="email" className={cls('companyEmail')} {...register('companyEmail')} /></Field>
          <Field id="companyPhone" label="Phone"><input id="companyPhone" type="tel" className="input" {...register('companyPhone')} /></Field>
          <Field id="website" label="Website"><input id="website" className="input" placeholder="https://" {...register('website')} /></Field>
          <Field id="companyAddress" label="Address"><input id="companyAddress" className="input" {...register('companyAddress')} /></Field>
          <Field id="timezone" label="Timezone" error={e('timezone')}><input id="timezone" list="tz-list" className={cls('timezone')} {...register('timezone')} /><datalist id="tz-list">{zones.map((z) => <option key={z} value={z} />)}</datalist></Field>
          <Field id="currency" label="Currency"><select id="currency" className="input" {...register('currency')}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field id="password" label="Password" error={e('password')}><input id="password" type="password" autoComplete="new-password" className={cls('password')} {...register('password')} /></Field>
          <Field id="confirm" label="Confirm password" error={e('confirm')}><input id="confirm" type="password" autoComplete="new-password" className={cls('confirm')} {...register('confirm')} /></Field>
          <p className="sm:col-span-2 text-xs text-muted">At least 8 characters with an uppercase letter, a lowercase letter and a number. We will email a link to verify your address before you can sign in.</p>
        </div>

        {err && <p className="text-sm text-accent font-medium">{err}</p>}
        <div className="flex items-center justify-between gap-3">
          {step === 1 ? <Link to="/admin/login" className="text-sm font-semibold text-sky-700 dark:text-sky-300">Back to sign in</Link>
            : <Button type="button" variant="ghost" onClick={() => setStep(1)}>Back</Button>}
          {step === 1 ? <Button type="button" onClick={next}>Next</Button> : <Button type="submit" loading={isSubmitting}>Create account</Button>}
        </div>
      </form>
    </AuthLayout>
  );
}

export function VerifyEmail() {
  const [sp] = useSearchParams();
  const [state, setState] = useState<'loading' | 'ok' | 'fail'>('loading');
  const [msg, setMsg] = useState('');
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return; ran.current = true;
    const token = sp.get('token');
    if (!token) { setState('fail'); setMsg('This verification link is incomplete.'); return; }
    api.post('/auth/verify-email', { token }).then((r) => { setState('ok'); setMsg(r.data.message); }).catch((x) => { setState('fail'); setMsg(errMsg(x)); });
  }, [sp]);
  return (
    <AuthLayout title={state === 'ok' ? 'Email verified' : state === 'fail' ? 'Verification failed' : 'Verifying...'} subtitle="NEXORA HRMS admin account">
      <div className="text-sm space-y-4">
        {state === 'loading' && <div className="skeleton h-8 w-full" />}
        {state === 'ok' && <div className="flex items-start gap-3"><CheckCircle2 className="w-6 h-6 text-emerald-500 shrink-0" /><p>{msg}</p></div>}
        {state === 'fail' && <div className="flex items-start gap-3"><XCircle className="w-6 h-6 text-accent shrink-0" /><p>{msg}</p></div>}
        {state !== 'loading' && <Link to="/admin/login" className="btn btn-primary w-full">Go to admin sign in</Link>}
      </div>
    </AuthLayout>
  );
}

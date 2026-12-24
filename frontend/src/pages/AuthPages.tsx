import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import AuthLayout from '../layouts/AuthLayout';
import { Button } from '../components/ui';
import { api, errMsg } from '../services/api';
import { useToast } from '../contexts/ToastContext';

const pwd = z.string().min(8, 'At least 8 characters').regex(/[a-z]/, 'Add a lowercase letter').regex(/[A-Z]/, 'Add an uppercase letter').regex(/[0-9]/, 'Add a number');
const Err = ({ m }: { m?: string }) => (m ? <p className="text-xs text-accent mt-1">{m}</p> : null);
const Lbl = ({ id, t }: { id: string; t: string }) => <label htmlFor={id} className="block text-xs font-semibold text-muted mb-1">{t}</label>;

export function ForgotPassword() {
  const [done, setDone] = useState(false); const [err, setErr] = useState('');
  const schema = z.object({ email: z.string().email('Enter a valid email') });
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });
  return (
    <AuthLayout title="Forgot password" subtitle="We will email you a reset link">
      {done ? <div className="text-sm space-y-3"><p>If that email exists, a reset link has been generated.</p><p className="text-muted">Check your inbox and spam folder.</p><Link to="/login" className="btn btn-ghost w-full">Back to sign in</Link></div> : (
        <form noValidate className="space-y-3" onSubmit={handleSubmit(async (v) => { setErr(''); try { await api.post('/auth/forgot-password', v); setDone(true); } catch (e) { setErr(errMsg(e)); } })}>
          <div><Lbl id="em" t="Email" /><input id="em" type="email" className="input" {...register('email')} /><Err m={errors.email?.message} /></div>
          {err && <p className="text-sm text-accent">{err}</p>}
          <Button type="submit" loading={isSubmitting} className="w-full">Send reset link</Button>
          <Link to="/login" className="block text-center text-sm font-semibold text-sky-700 dark:text-sky-300">Back to sign in</Link>
        </form>
      )}
    </AuthLayout>
  );
}

export function ResetPassword({ invite = false }: { invite?: boolean }) {
  const [sp] = useSearchParams(); const nav = useNavigate(); const { toast } = useToast(); const [err, setErr] = useState('');
  const schema = z.object({ password: pwd, confirm: z.string() }).refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Passwords do not match' });
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });
  return (
    <AuthLayout title={invite ? 'Verify your email' : 'Reset password'} subtitle={invite ? 'Set a password to activate your account' : 'Choose a new password'}>
      <form noValidate className="space-y-3" onSubmit={handleSubmit(async (v) => { setErr(''); try { await api.post('/auth/reset-password', { token: sp.get('token'), password: v.password }); toast('success', 'Password updated. Please sign in.'); nav('/login'); } catch (e) { setErr(errMsg(e)); } })}>
        <div><Lbl id="pw" t="New password" /><input id="pw" type="password" autoComplete="new-password" className="input" {...register('password')} /><Err m={errors.password?.message} /></div>
        <div><Lbl id="cf" t="Confirm password" /><input id="cf" type="password" autoComplete="new-password" className="input" {...register('confirm')} /><Err m={errors.confirm?.message} /></div>
        {err && <p className="text-sm text-accent font-medium">{err}</p>}
        <Button type="submit" loading={isSubmitting} className="w-full">Update password</Button>
      </form>
    </AuthLayout>
  );
}

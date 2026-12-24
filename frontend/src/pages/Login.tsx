import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import AuthLayout from '../layouts/AuthLayout';
import { Button } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { api, errMsg } from '../services/api';

const schema = z.object({ email: z.string().min(1, 'Email is required').email('Enter a valid email'), password: z.string().min(1, 'Password is required'), remember: z.boolean().optional() });

export default function Login({ admin = false }: { admin?: boolean }) {
  const { login } = useAuth();
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [sending, setSending] = useState(false);
  const { register, handleSubmit, getValues, formState: { errors, isSubmitting } } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });
  return (
    <AuthLayout title={admin ? 'Admin login' : 'Welcome back'} subtitle={admin ? 'Only for the company administrator' : 'Sign in to your workspace'}>
      <form onSubmit={handleSubmit(async (v) => { setErr(''); try { await login(v.email, v.password, !!v.remember, admin ? 'admin' : 'staff'); } catch (e) { setErr(errMsg(e)); } })} className="space-y-3" noValidate>
        <div><label className="block text-xs font-semibold text-muted mb-1" htmlFor="email">Email</label><input id="email" type="email" autoComplete="username" className={`input ${errors.email ? 'err' : ''}`} {...register('email')} />{errors.email && <p className="text-xs text-accent mt-1">{errors.email.message}</p>}</div>
        <div><label className="block text-xs font-semibold text-muted mb-1" htmlFor="password">Password</label><input id="password" type="password" autoComplete="current-password" className={`input ${errors.password ? 'err' : ''}`} {...register('password')} />{errors.password && <p className="text-xs text-accent mt-1">{errors.password.message}</p>}</div>
        <div className="flex items-center justify-between text-sm"><label className="flex items-center gap-2"><input type="checkbox" className="accent-[#9CC6E0]" {...register('remember')} />Remember me</label><Link to="/forgot-password" className="font-semibold text-sky-700 dark:text-sky-300">Forgot password?</Link></div>
        {err && <p className="text-sm text-accent font-medium">{err}</p>}
        {err.startsWith('Email not verified') && (
          <Button type="button" variant="ghost" loading={sending} className="w-full" onClick={async () => {
            const email = getValues('email'); if (!email) return;
            setSending(true); setNotice('');
            try { const r = await api.post('/auth/resend-verification', { email }); setNotice(r.data.message); if (r.data.devVerifyLink) console.info('Dev verification link:', r.data.devVerifyLink); } catch (e) { setNotice(errMsg(e)); } finally { setSending(false); }
          }}>Resend verification email</Button>
        )}
        {notice && <p className="text-sm text-emerald-600 dark:text-emerald-300 font-medium">{notice}</p>}
        <Button type="submit" loading={isSubmitting} className="w-full">Sign in</Button>
      </form>
      <p className="text-sm text-muted mt-4 text-center"><Link to={admin ? '/login' : '/admin/login'} className="font-semibold text-sky-700 dark:text-sky-300">{admin ? 'HR / Employee login' : 'Admin login'}</Link></p>
      <div className="mt-4 pt-4 border-t border-white/20 text-center text-sm text-muted">New company? <Link to="/signup" className="font-semibold text-sky-700 dark:text-sky-300">Create admin account</Link></div>
    </AuthLayout>
  );
}

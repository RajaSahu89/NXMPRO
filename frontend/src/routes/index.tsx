import { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { Role } from '../types';
import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { BillingProvider, useBilling } from '../contexts/BillingContext';
import Pricing from '../pages/Pricing';
import AppLayout from '../layouts/AppLayout';
import Login from '../pages/Login';
import { ForgotPassword, ResetPassword } from '../pages/AuthPages';
import { Signup, VerifyEmail } from '../pages/Signup';
import Dashboard from '../pages/Dashboard';
import Employees from '../pages/Employees';
import EmployeeDetail from '../pages/EmployeeDetail';
import Departments from '../pages/Departments';
import Attendance from '../pages/Attendance';
import Leaves from '../pages/Leaves';
import Chat from '../pages/Chat';
import Payroll from '../pages/Payroll';
import Recruitment from '../pages/Recruitment';
import Performance from '../pages/Performance';
import Tasks from '../pages/Tasks';
import Documents from '../pages/Documents';
import Announcements from '../pages/Announcements';
import Reports from '../pages/Reports';
import Notifications from '../pages/Notifications';
import Settings from '../pages/Settings';
import Profile from '../pages/Profile';

const Splash = () => <div className="min-h-screen grid place-items-center"><div className="skeleton w-48 h-8" /></div>;

function Protected({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <Splash />;
  return user ? <>{children}</> : <Navigate to="/login" replace />;
}
function Guest({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <Splash />;
  return user ? <Navigate to="/" replace /> : <>{children}</>;
}
function RoleGate({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { user } = useAuth();
  return roles.includes(user!.role) ? <>{children}</> : <Navigate to="/" replace />;
}
function FeatureGate({ feature, name, children }: { feature: string; name: string; children: ReactNode }) {
  const { has, planFor } = useBilling();
  if (has(feature)) return <>{children}</>;
  return (
    <div className="glass max-w-lg mx-auto mt-16 p-8 text-center">
      <Lock className="w-8 h-8 mx-auto mb-3 text-accent" />
      <h2 className="text-xl font-extrabold">{name} is not in your plan</h2>
      <p className="text-sm text-muted mt-1">Upgrade to {planFor(feature)} or higher to use {name.toLowerCase()}.</p>
      <Link to="/pricing" className="btn btn-primary mt-5">See plans</Link>
    </div>
  );
}
const STAFF: Role[] = ['SUPER_ADMIN', 'HR_ADMIN', 'MANAGER'];
const HRR: Role[] = ['SUPER_ADMIN', 'HR_ADMIN'];

export default function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<Guest><Login /></Guest>} />
      <Route path="/admin/login" element={<Guest><Login admin /></Guest>} />
      <Route path="/signup" element={<Guest><Signup /></Guest>} />
      <Route path="/verify-email" element={<VerifyEmail />} />
      <Route path="/forgot-password" element={<Guest><ForgotPassword /></Guest>} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/set-password" element={<ResetPassword invite />} />
      <Route element={<Protected><BillingProvider><AppLayout /></BillingProvider></Protected>}>
        <Route index element={<Dashboard />} />
        <Route path="profile" element={<Profile />} />
        <Route path="employees" element={<RoleGate roles={STAFF}><Employees /></RoleGate>} />
        <Route path="employees/:id" element={<EmployeeDetail />} />
        <Route path="departments" element={<RoleGate roles={STAFF}><Departments /></RoleGate>} />
        <Route path="attendance" element={<Attendance />} />
        <Route path="leaves" element={<Leaves />} />
        <Route path="payroll" element={<FeatureGate feature="payroll" name="Payroll"><Payroll /></FeatureGate>} />
        <Route path="recruitment" element={<RoleGate roles={HRR}><FeatureGate feature="recruitment" name="Recruitment"><Recruitment /></FeatureGate></RoleGate>} />
        <Route path="performance" element={<FeatureGate feature="performance" name="Performance"><Performance /></FeatureGate>} />
        <Route path="tasks" element={<FeatureGate feature="tasks" name="Tasks"><Tasks /></FeatureGate>} />
        <Route path="documents" element={<FeatureGate feature="documents" name="Documents"><Documents /></FeatureGate>} />
        <Route path="chat" element={<FeatureGate feature="chat" name="Chat"><Chat /></FeatureGate>} />
        <Route path="announcements" element={<Announcements />} />
        <Route path="reports" element={<RoleGate roles={STAFF}><FeatureGate feature="reports" name="Reports"><Reports /></FeatureGate></RoleGate>} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="pricing" element={<RoleGate roles={HRR}><Pricing /></RoleGate>} />
        <Route path="settings" element={<Settings />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

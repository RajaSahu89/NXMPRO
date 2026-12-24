export type FeatureKey = 'documents' | 'payroll' | 'tasks' | 'recruitment' | 'performance' | 'reports' | 'payroll_hold' | 'chat';
export interface Plan {
  code: string; name: string; tagline: string; monthlyPrice: number; yearlyPrice: number;
  employeeLimit: number | null; storageGb: number; features: FeatureKey[]; highlights: string[];
}
const BASE = ['Employee directory, departments and designations', 'Check-in / check-out attendance', 'Leave requests and approvals', 'Holiday calendar and announcements'];
export const PLANS: Plan[] = [
  { code: 'STARTER', name: 'Starter', tagline: 'For tiny teams getting started', monthlyPrice: 0, yearlyPrice: 0, employeeLimit: 10, storageGb: 0, features: [], highlights: [...BASE, '1 HR admin'] },
  { code: 'BASIC', name: 'Basic', tagline: 'Core HR for growing teams', monthlyPrice: 999, yearlyPrice: 9990, employeeLimit: 50, storageGb: 1, features: ['documents', 'chat'],
    highlights: ['Everything in Starter', 'Attendance corrections and break tracking', 'Custom leave types and balances', 'Live team chat (group and private)', 'Employee documents (1 GB)', 'CSV export'] },
  { code: 'GROWTH', name: 'Growth', tagline: 'Payroll and team work in one place', monthlyPrice: 1499, yearlyPrice: 14990, employeeLimit: 100, storageGb: 5, features: ['documents', 'chat', 'payroll', 'tasks'],
    highlights: ['Everything in Basic', 'Payroll with salary structures', 'Payslip PDFs for every employee', 'Task board with comments', 'Documents (5 GB)'] },
  { code: 'PRO', name: 'Pro', tagline: 'Hiring, performance and insights', monthlyPrice: 2499, yearlyPrice: 24990, employeeLimit: 250, storageGb: 10, features: ['documents', 'chat', 'payroll', 'tasks', 'recruitment', 'performance', 'reports'],
    highlights: ['Everything in Growth', 'Recruitment pipeline and interviews', 'Performance reviews, goals and KPIs', 'Reports and analytics dashboards', 'Document expiry alerts (10 GB)'] },
  { code: 'BUSINESS', name: 'Business', tagline: 'Control and approvals at scale', monthlyPrice: 4499, yearlyPrice: 44990, employeeLimit: 750, storageGb: 25, features: ['documents', 'chat', 'payroll', 'tasks', 'recruitment', 'performance', 'reports', 'payroll_hold'],
    highlights: ['Everything in Pro', 'Hold payroll for individual employees', 'Audit logs and multi-level approvals', 'Overtime and shift rules', 'Documents (25 GB)'] },
  { code: 'ENTERPRISE', name: 'Enterprise', tagline: 'Unlimited scale, priority support', monthlyPrice: 11899, yearlyPrice: 118990, employeeLimit: null, storageGb: 100, features: ['documents', 'chat', 'payroll', 'tasks', 'recruitment', 'performance', 'reports', 'payroll_hold'],
    highlights: ['Everything in Business', 'Unlimited employees', 'Hold payroll for individual employees', 'SSO, white-label branding and custom domain', 'Multiple branches and priority support (100 GB)'] },
];
export const planByCode = (code?: string) => PLANS.find((p) => p.code === code) ?? PLANS[0];

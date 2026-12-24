import { createContext, ReactNode, useContext } from 'react';
import { useApi } from '../hooks/useApi';

export interface Plan {
  code: string; name: string; tagline: string; monthlyPrice: number; yearlyPrice: number;
  employeeLimit: number | null; storageGb: number; features: string[]; highlights: string[];
}
export interface Billing { plans: Plan[]; subscription: { planCode: string; cycle: 'MONTHLY' | 'YEARLY'; expiresAt?: string; expired?: boolean }; plan: Plan; usage: { employees: number }; paymentsEnabled: boolean }
interface Ctx { billing: Billing | null; has: (feature: string) => boolean; planFor: (feature: string) => string; reload: () => void }

const BillingCtx = createContext<Ctx>({ billing: null, has: () => true, planFor: () => '', reload: () => {} });
export const useBilling = () => useContext(BillingCtx);

export function BillingProvider({ children }: { children: ReactNode }) {
  const { data, reload } = useApi<Billing>('/billing');
  const has = (f: string) => !data || data.plan.features.includes(f);
  const planFor = (f: string) => data?.plans.find((p) => p.features.includes(f))?.name ?? '';
  return <BillingCtx.Provider value={{ billing: data, has, planFor, reload }}>{children}</BillingCtx.Provider>;
}

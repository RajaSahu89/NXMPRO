import { companyId, runAs } from './config/tenant';
import { env } from './config/env';
import { prisma, rootPrisma } from './config/prisma';
import app from './app';
import { startJobs } from './jobs';
import { checkMailSetup } from './utils/mail';
async function forceEnterpriseInDev() {
  if (env.isProd || process.env.DEV_FORCE_ENTERPRISE === 'false') return;
  try {
    const value = { planCode: 'ENTERPRISE', cycle: 'YEARLY', startedAt: new Date().toISOString() };
    for (const c of await rootPrisma.company.findMany()) {
      await runAs(c.id, async () => {
        await prisma.companySetting.upsert({ where: { companyId_key: { companyId: companyId(), key: 'billing.subscription' } }, update: { value }, create: { key: 'billing.subscription', value } });
      });
    }
    console.log('  Dev mode: plan set to Enterprise (yearly, unlimited employees)');
  } catch (e) { console.warn('  Could not set the dev plan:', (e as Error).message); }
}

app.listen(env.port, () => {
  console.log(`\n  NEXORA HRMS API  ->  http://localhost:${env.port}/api/health\n`);
  checkMailSetup();
  forceEnterpriseInDev();
  startJobs();
});

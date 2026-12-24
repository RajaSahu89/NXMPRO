import { RoleName } from '@prisma/client';
import bcrypt from 'bcrypt';
import 'dotenv/config';
import { prisma as db, rootPrisma as prisma } from '../backend/src/config/prisma';
import { runAs } from '../backend/src/config/tenant';

async function main() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  const companyName = process.env.COMPANY_NAME?.trim();
  if (!companyName) throw new Error('Set COMPANY_NAME');
  if (!email || !password || password.length < 8) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (min 8 characters)');
  for (const name of Object.values(RoleName)) {
    await prisma.role.upsert({ where: { name }, update: {}, create: { name, description: name.replace('_', ' ') } });
  }
  const role = await prisma.role.findUniqueOrThrow({ where: { name: 'SUPER_ADMIN' } });
  if (await prisma.user.findUnique({ where: { email } })) throw new Error('This email is already in use');
  if (await prisma.company.findFirst({ where: { name: companyName } })) throw new Error('A company with this name already exists');
  const passwordHash = await bcrypt.hash(password, 12);
  const company = await prisma.company.create({ data: { name: companyName } });
  await runAs(company.id, async () => {
    const user = await db.user.create({ data: { email, passwordHash, roleId: role.id } });
    const employee = await db.employee.create({ data: { employeeCode: 'NX-0001', userId: user.id, firstName: 'Company', lastName: 'Admin', email, joiningDate: new Date(), skills: [] } });
    await db.companySetting.create({ data: { key: 'company.profile', value: { name: companyName, logoUrl: null, timezone: 'UTC', currency: 'INR', email, phone: '', address: '' } } });
    for (const [name, code, defaultDays, isPaid] of [['Casual Leave', 'CL', 12, true], ['Sick Leave', 'SL', 10, true], ['Paid Leave', 'PL', 15, true], ['Unpaid Leave', 'UL', 0, false]] as const) {
      const t = await db.leaveType.create({ data: { name, code, defaultDays, isPaid } });
      await db.leaveBalance.create({ data: { employeeId: employee.id, leaveTypeId: t.id, year: new Date().getFullYear(), allocated: defaultDays } });
    }
  });
  console.log(`Company "${companyName}" created. Admin: ${email}`);
}

main().catch((e) => { console.error(e.message); process.exit(1); }).finally(() => prisma.$disconnect());

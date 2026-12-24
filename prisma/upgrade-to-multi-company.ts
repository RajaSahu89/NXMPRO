import 'dotenv/config';
import { rootPrisma as prisma } from '../backend/src/config/prisma';

async function main() {
  const orphan = await prisma.user.count({ where: { companyId: '' } });
  if (!orphan) { console.log('Nothing to upgrade'); return; }
  const profile = await prisma.companySetting.findFirst({ where: { companyId: '', key: 'company.profile' } });
  const name = (profile?.value as any)?.name || 'My Company';
  await prisma.$transaction(async (tx) => {
    const { id } = await tx.company.create({ data: { name } });
    const where = { companyId: '' }, data = { companyId: id };
    await tx.user.updateMany({ where, data });
    await tx.employee.updateMany({ where, data });
    await tx.department.updateMany({ where, data });
    await tx.designation.updateMany({ where, data });
    await tx.attendance.updateMany({ where, data });
    await tx.attendanceBreak.updateMany({ where, data });
    await tx.leaveType.updateMany({ where, data });
    await tx.leaveRequest.updateMany({ where, data });
    await tx.leaveBalance.updateMany({ where, data });
    await tx.payroll.updateMany({ where, data });
    await tx.salaryComponent.updateMany({ where, data });
    await tx.payslip.updateMany({ where, data });
    await tx.jobVacancy.updateMany({ where, data });
    await tx.candidate.updateMany({ where, data });
    await tx.application.updateMany({ where, data });
    await tx.interview.updateMany({ where, data });
    await tx.performanceReview.updateMany({ where, data });
    await tx.employeeGoal.updateMany({ where, data });
    await tx.task.updateMany({ where, data });
    await tx.taskComment.updateMany({ where, data });
    await tx.document.updateMany({ where, data });
    await tx.announcement.updateMany({ where, data });
    await tx.notification.updateMany({ where, data });
    await tx.holiday.updateMany({ where, data });
    await tx.auditLog.updateMany({ where, data });
    await tx.payment.updateMany({ where, data });
    await tx.companySetting.updateMany({ where, data });
    await tx.chatMessage.updateMany({ where, data });
    await tx.chatMute.updateMany({ where, data });
  });
  console.log(`Existing data moved into company "${name}"`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());

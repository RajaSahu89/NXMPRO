import { prisma } from '../config/prisma';
import { AppError } from './http';
const REFS: Record<string, string> = {
  departmentId: 'department', designationId: 'designation', leaveTypeId: 'leaveType',
  employeeId: 'employee', employeeIds: 'employee', managerId: 'employee', headId: 'employee',
  assigneeId: 'employee', interviewerId: 'employee', reviewerId: 'employee',
  vacancyId: 'jobVacancy', applicationId: 'application', candidateId: 'candidate',
  userId: 'user', recipientId: 'user',
};

export async function assertOwned(input: unknown) {
  if (!input || typeof input !== 'object') return;
  for (const [key, value] of Object.entries(input)) {
    const model = REFS[key];
    if (!model) continue;
    const ids = [...new Set([value].flat().filter((v): v is string => typeof v === 'string' && v !== ''))];
    if (!ids.length) continue;
    const found = await (prisma as any)[model].count({ where: { id: { in: ids } } });
    if (found !== ids.length) throw new AppError(404, 'Record not found');
  }
}

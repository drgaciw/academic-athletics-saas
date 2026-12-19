import { assertCanReadStudentCompliance } from '../middleware/studentAccess'

describe('assertCanReadStudentCompliance', () => {
  const target = {
    id: 'user-db-1',
    clerkId: 'clerk-1',
    studentProfile: { studentId: 'STU-001' },
  }

  it('allows compliance, admin, staff, and coach roles', () => {
    for (const role of ['COMPLIANCE', 'ADMIN', 'STAFF', 'COACH']) {
      expect(() =>
        assertCanReadStudentCompliance({ id: 'other-user', role }, target)
      ).not.toThrow()
    }
  })

  it('allows a student to read their own compliance record by db id, clerkId, or studentId', () => {
    expect(() =>
      assertCanReadStudentCompliance({ id: 'user-db-1', role: 'STUDENT' }, target)
    ).not.toThrow()
    expect(() =>
      assertCanReadStudentCompliance({ clerkId: 'clerk-1', role: 'STUDENT_ATHLETE' }, target)
    ).not.toThrow()
    expect(() =>
      assertCanReadStudentCompliance({ userId: 'STU-001', role: 'STUDENT' }, target)
    ).not.toThrow()
  })

  it('blocks a student from reading another student compliance record', () => {
    expect(() =>
      assertCanReadStudentCompliance({ id: 'user-db-2', clerkId: 'clerk-2', role: 'STUDENT' }, target)
    ).toThrow(/own compliance records/i)
  })
})

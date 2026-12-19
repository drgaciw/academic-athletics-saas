'use client'

import { Button } from '@aah/ui'
import { useState } from 'react'
import { deleteStudent } from '../../app/students/actions'
import { toast } from 'sonner'

type DeleteStudentButtonProps = {
  studentId: string
}

function isRedirectError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'digest' in error &&
    typeof (error as { digest?: unknown }).digest === 'string' &&
    (error as { digest: string }).digest.startsWith('NEXT_REDIRECT')
  )
}

export function DeleteStudentButton({ studentId }: DeleteStudentButtonProps) {
  const [isDeleting, setIsDeleting] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)

  const handleDelete = async () => {
    setIsDeleting(true)

    try {
      const result = await deleteStudent(studentId)

      if (result?.success === false) {
        toast.error(result.error || 'Failed to delete student')
        setIsDeleting(false)
      } else {
        toast.success('Student deleted successfully')
      }
    } catch (error) {
      if (isRedirectError(error)) {
        toast.success('Student deleted successfully')
        throw error
      }
      console.error('Delete error:', error)
      toast.error('Failed to delete student')
      setIsDeleting(false)
    }
  }

  if (showConfirm) {
    return (
      <div className="flex gap-2">
        <Button
          onClick={handleDelete}
          disabled={isDeleting}
          variant="destructive"
          size="sm"
        >
          {isDeleting ? 'Deleting...' : 'Confirm Delete'}
        </Button>
        <Button
          onClick={() => setShowConfirm(false)}
          disabled={isDeleting}
          variant="outline"
          size="sm"
        >
          Cancel
        </Button>
      </div>
    )
  }

  return (
    <Button onClick={() => setShowConfirm(true)} variant="destructive">
      Delete Student
    </Button>
  )
}

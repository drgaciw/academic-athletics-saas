const BLOCKED_PHRASE_PATTERNS: RegExp[] = [
  /\byou(?:\s+are|(?:'|\u2019)?re)(?:\s+\w+){0,5}\s+eligible\b/gi,
  /\byou(?:\s+are|(?:'|\u2019)?re)(?:\s+\w+){0,5}\s+ineligible\b/gi,
  /\byou (?:can|may)(?:\s+\w+){0,3}\s+(?:play|compete)\b/gi,
  /\byou(?:\s+are|(?:'|\u2019)?re)(?:\s+\w+){0,3}\s+(?:allowed|permitted|authorized|approved) to\s+(?:play|compete)\b/gi,
  /\byou(?:\s+have|(?:'|\u2019)?ve)\s+been\s+cleared\b/gi,
  /\byou\s+qualify\s+to\s+(?:play|compete)\b/gi,
  /\byour\s+status\s+is\s+(?:eligible|ineligible|cleared)\b/gi,
  /\bcleared to compete\b/gi,
  /\byou are cleared\b/gi,
  /\bcleared for competition\b/gi,
]

const STANDARD_DISCLAIMER =
  '\n\n---\nThis is preliminary decision support only. Institutional compliance staff make official eligibility determinations. Contact your athletics compliance office for an authoritative answer.'

const REPLACEMENT_NO_REVIEW =
  'Based on the information available here, I cannot provide a final competition eligibility determination. Your athletics compliance office must confirm official status.'

const REPLACEMENT_WITH_REVIEW =
  'Official competition eligibility must still be confirmed by your athletics compliance office; recorded reviews in AAH do not replace that authority in this assistant.'

export type EligibilityGuardInput = {
  userRole: string
  /** True when a compliance reviewer has recorded a review on file (PRD v2.2). */
  hasRecordedComplianceReview: boolean
}

export function normalizeAiRole(role?: string | null): string {
  const normalized = (role ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_')
  if (normalized === 'STUDENT' || normalized === 'STUDENT_ATHLETE') {
    return 'STUDENT'
  }
  return normalized
}

export function eligibilityResponseGuard(
  text: string,
  ctx: EligibilityGuardInput
): { text: string; wasModified: boolean; reason?: string } {
  if (normalizeAiRole(ctx.userRole) !== 'STUDENT') {
    return { text, wasModified: false }
  }

  const replacement = ctx.hasRecordedComplianceReview ? REPLACEMENT_WITH_REVIEW : REPLACEMENT_NO_REVIEW

  let out = text
  let wasModified = false
  for (const re of BLOCKED_PHRASE_PATTERNS) {
    const next = out.replace(re, replacement)
    if (next !== out) {
      out = next
      wasModified = true
    }
  }

  if (wasModified || shouldAppendDisclaimer(out)) {
    if (!out.toLowerCase().includes('preliminary decision support')) {
      out = out.trimEnd() + STANDARD_DISCLAIMER
      wasModified = true
    }
  }

  return {
    text: out,
    wasModified,
    reason: wasModified ? 'student_eligibility_guard' : undefined,
  }
}

function shouldAppendDisclaimer(text: string): boolean {
  const lower = text.toLowerCase()
  return (
    lower.includes('eligib') ||
    lower.includes('ncaa') ||
    (lower.includes('compliance') && lower.includes('elig')) ||
    lower.includes('progress toward') ||
    lower.includes('transfer portal') ||
    lower.includes('redshirt') ||
    lower.includes('waiver') ||
    /\bptd\b/.test(lower) ||
    lower.includes('full-time') ||
    lower.includes('academic certification') ||
    /\b(?:play|compete)\s+(?:this|next)\s+(?:season|term|semester|year)\b/.test(lower)
  )
}

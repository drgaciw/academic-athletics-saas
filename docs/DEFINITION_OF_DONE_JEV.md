# Definition of Done (`typesafe/jev`) Evaluation Reference

**Status:** Active  
**Evaluator Model:** Cloudflare Workers AI `typesafe/jev`  
**Core Scorer Module:** [`packages/ai-evals/src/scorers/jev-scorer.ts`](../packages/ai-evals/src/scorers/jev-scorer.ts)  
**Environment Schema:** [`packages/config/env/index.ts`](../packages/config/env/index.ts) (`@aah/config/env`)  
**CLI Gate Runner:** [`scripts/jev-dod-gate.ts`](../scripts/jev-dod-gate.ts)  
**Design Spec:** [`docs/superpowers/specs/2026-11-17-jev-definition-of-done-rubrics-design.md`](./superpowers/specs/2026-11-17-jev-definition-of-done-rubrics-design.md)

---

## 1. Overview: Why `typesafe/jev` for Athletic Academics Hub

Cloudflare Workers AI **`typesafe/jev`** is a non-generative, single-pass **"System One" structured decision model**. Rather than generating free-form prose explanations like an LLM-as-judge (`LLMJudgeScorer`), `typesafe/jev` evaluates a structured `state` snapshot against typed `questions` and returns calibrated numeric outputs across three primitives:

| Primitive | Output Shape | Use in Definition of Done Gates |
| :--- | :--- | :--- |
| **`noul`** | Calibrated yes/no probability $P(\text{yes}) \in [0, 1]$ | Binary hard gates (e.g., zero leaked secrets, type-check exit 0, FERPA isolation intact) |
| **`choice`** | Selected option key + per-option probabilities + `confidence` $\in [0, 1]$ | Categorical release/routing classification (e.g., `release_tier`, `routing_action`, `vertical_maturity_classification`, `merge_action`) |
| **`score`** | Ordinal spectrum rating normalized to $[0, 1]$ across an ordered `criteria` array | 4-level maturity and quality grading (`env_completeness_level`, `code_and_test_quality`, etc.) |

### Why Athletic Academics Hub Enforces DoD Gates with Jev

1. **Eliminates Subjective "100% Complete" Claims:** Prior audits ([`docs/reports/requirements-gap-analysis-remediation-plan.md`](./reports/requirements-gap-analysis-remediation-plan.md)) uncovered completion claims on subsystems with failing type-checks, stubbed routes, or unbuilt features (such as transfer-credit specs). Jev enforces verifiable, thresholded gates before work can be marked Done.
2. **Zero Text-Generation Hallucination:** Because `typesafe/jev` outputs calibrated probabilities and discrete choices rather than unconstrained rationales, gate decisions are reproducible and directly actionable in CI/CD and release checklists.
3. **PRD v2.2 & FERPA Safety Enforcement:** Student-facing NCAA eligibility AI responses and FERPA-protected student records require non-compensatory safety checks (`no_fabricated_ncaa_bylaws`, `zero_unauthorized_pii_disclosure`, `cross_student_isolation_intact`) that cannot be overridden by high style or completeness scores.

### Project Rubric Suite Summary (`ALL_JEV_DOD_RUBRICS`)

| # | Rubric ID | `JevDoDRubrics` Property | Target Scope | `passingScore` |
| :-: | :--- | :--- | :--- | :---: |
| 1 | `env-config-dod` | `JevDoDRubrics.envConfigDoD` | `.env*`, `@aah/config/env`, service startup configs | `0.85` |
| 2 | `engineering-pr-dod` | `JevDoDRubrics.engineeringPrDoD` | Any PR, branch, or package completion claim | `0.85` |
| 3 | `student-eligibility-ai-dod` | `JevDoDRubrics.studentEligibilityAiDoD` | `services/ai`, `apps/student` chat, `@aah/ui` disclaimer | `0.90` |
| 4 | `ferpa-security-dod` | `JevDoDRubrics.ferpaSecurityDoD` | API routes, AI tools, Prisma queries, audit logs | `0.92` |
| 5 | `product-vertical-dod` | `JevDoDRubrics.productVerticalDoD` | End-to-end features across `apps/*`, `services/*`, `packages/database` | `0.85` |
| 6 | `dependency-renovate-dod` | `JevDoDRubrics.dependencyRenovateDoD` | Phased Renovate dependency updates (`renovate.json`) | `0.80` |

---

## 2. Required Environment Variables & `@aah/config/env`

`JevScorer` connects to Cloudflare Workers AI via native `fetch` (zero extra SDK dependencies) targeting:

```text
POST https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/ai/run/${JEV_MODEL_ID}
```

When `CLOUDFLARE_AI_GATEWAY_URL` is configured, requests are routed to that gateway URL instead.

### Environment Variables

Defined in [`.env.example`](../.env.example), [`services/ai/.env.example`](../services/ai/.env.example), and validated via **`jevEnvSchema`** (`JevEnv`) and **`aiServiceEnvSchema`** in [`packages/config/env/index.ts`](../packages/config/env/index.ts) (`@aah/config/env`):

| Variable | Required | Default / Validation in `jevEnvSchema` | Purpose |
| :--- | :---: | :--- | :--- |
| `CLOUDFLARE_ACCOUNT_ID` | Yes (for live eval) | `z.string().min(1).optional()` | Cloudflare account identifier used in the Workers AI `/ai/run` endpoint |
| `CLOUDFLARE_API_TOKEN` | Yes (for live eval) | `z.string().min(1).optional()` | Bearer token with Workers AI Read/Run permissions |
| `CLOUDFLARE_AI_GATEWAY_URL` | Optional | `z.string().url().optional()` | Optional Cloudflare AI Gateway endpoint override for caching/observability |
| `JEV_MODEL_ID` | Optional | `z.string().default('typesafe/jev')` | Workers AI model identifier (`typesafe/jev`) |

Example `.env.example` block:

```dotenv
# Cloudflare Workers AI / TypeSafe Jev (Structured Evaluation & DoD Gates)
CLOUDFLARE_ACCOUNT_ID=your-cloudflare-account-id
CLOUDFLARE_API_TOKEN=your-cloudflare-workers-ai-token
CLOUDFLARE_AI_GATEWAY_URL=
JEV_MODEL_ID=typesafe/jev
```

> [!WARNING]
> **Secret Hygiene Rule:** Never commit real API keys, tokens, or live Clerk test keys (`pk_test_...` / `sk_test_...`) to `.env.example` or `.env.local.backup`. Always use sanitized placeholders (`pk_test_xxx`, `sk_test_xxx`, `your-cloudflare-workers-ai-token`). Dry-run tooling (`scripts/jev-dod-gate.ts --dry-run`) inspects `.env*` presence and secret patterns without ever printing secret values.

---

## 3. Decision Semantics & Non-Compensatory Hard-Gate Rules

Every `JevScorer.score()` evaluation returns a `ScorerResult` containing `score` (weighted average in `[0, 1]`), `passed` (`boolean`), `breakdown` (per-question numeric score), and `metadata` including:

- `decisionAction`: `'PROCEED' | 'ESCALATE_TO_HUMAN' | 'BLOCK'` (`JevDecisionAction`)
- `hardGateFailures`: array of question keys that failed a `hardGate: true` check
- `evaluations`: per-question `JevQuestionEvaluation` details
- `rawJevResponse`: normalized response returned by `typesafe/jev`

### Decision Action Semantics (`JevDecisionAction`)

| Decision Action | `passed` | Trigger Conditions | Required Next Step |
| :--- | :---: | :--- | :--- |
| **`PROCEED`** | `true` | Every `hardGate: true` question meets or exceeds its threshold (`minProbability`, `passingChoices` + `minConfidence`, or `minScore`) **AND** weighted `score >= rubric.passingScore`. | Gate passes; eligible for merge/release or automated progression. |
| **`ESCALATE_TO_HUMAN`** | `false` | No hard-block condition occurred, **but** one or more questions are borderline (`>= 0.50` while below the required threshold, on an allowed `choice` / `noul` / `score`) **or** weighted `score < rubric.passingScore` without a `< 0.50` failure. | Halt automated pass; route to human reviewer / compliance staff for verification. |
| **`BLOCK`** | `false` | Any of: (1) missing `CLOUDFLARE_ACCOUNT_ID` or `CLOUDFLARE_API_TOKEN`, HTTP non-2xx, malformed JSON, or `{ success: false }` envelope (fail-closed); (2) missing question key in response; (3) disallowed `choice` key; (4) hard-gate probability, confidence, or score `< 0.50`. | Reject immediately; fix the failing gate before re-running evaluation. |

### Non-Compensatory Hard-Gate Rules

1. **No Averaging Over Critical Failures:** `hardGate: true` questions are strictly non-compensatory. If a single hard gate fails (for example, `zero_unauthorized_pii_disclosure = 0.88` when `minProbability = 0.99`), `passed` is forced to `false` even if the weighted overall `score` exceeds `rubric.passingScore`.
2. **Fail-Closed Transport & Schema Errors:** Missing credentials, network timeouts, HTTP non-2xx responses, invalid JSON, or missing question keys never throw unhandled rejections and never fail open; `JevScorer` returns `{ score: 0, passed: false, metadata: { decisionAction: 'BLOCK' } }`.
3. **Envelope & Score Normalization:** `normalizeJevResponse` accepts Cloudflare `{ success: true, result: ... }`, `{ results: ... }`, `{ answers: ... }`, and direct keyed `{ [questionKey]: ... }` responses. Ordinal `score` values returned on a `1..K` index scale or `[0, 1]` scale are normalized cleanly to `[0, 1]`.

---

## 4. The 6 Project Definition of Done Rubrics

> [!NOTE]
> **Wire Format Rule:** Every JSON block below is a clean, copy-pasteable `typesafe/jev` wire payload (`{ "state": ..., "questions": ... }`). Each entry inside `questions` contains **only** the wire fields `{ "type", "instructions", "criteria" }`. Local enforcement metadata (`minProbability`, `passingChoices`, `minConfidence`, `minScore`, `hardGate`, `weight`, and rubric `passingScore`) is stripped by `buildJevPayload()` and enforced locally by `JevScorer` per the threshold table accompanying each rubric.

---

### 4.1 Gate 1 — Environment & Configuration DoD (`env-config-dod`)

- **Rubric ID:** `env-config-dod`
- **TypeScript Constant:** `JevDoDRubrics.envConfigDoD`
- **Target Scope:** `.env.example`, `.env.local.backup`, `packages/config/env/index.ts`, `services/*/.env.example`
- **Overall `passingScore`:** **`0.85`**

#### Thresholds & Hard Gates

| Question Key | Primitive | Hard Gate | Threshold / Passing Rule |
| :--- | :---: | :---: | :--- |
| `no_committed_secrets` | `noul` | Yes | $P(\text{yes}) \ge 0.95$ |
| `zod_schema_aligned` | `noul` | Yes | $P(\text{yes}) \ge 0.90$ |
| `required_service_urls_present` | `noul` | Yes | $P(\text{yes}) \ge 0.90$ |
| `env_completeness_level` | `score` | Graded Spectrum | 4-level normalized score $\ge 0.75$ |

#### Wire Payload (`typesafe/jev`)

```json
{
  "state": {
    "root_env_example_present": true,
    "committed_live_secret_patterns_found": 0,
    "clerk_placeholders_sanitized": true,
    "zod_schemas_checked": [
      "jevEnvSchema",
      "aiServiceEnvSchema",
      "complianceServiceEnvSchema",
      "integrationServiceEnvSchema",
      "advisingServiceEnvSchema",
      "supportServiceEnvSchema"
    ],
    "service_env_examples_present": [
      "services/ai/.env.example",
      "services/integration/.env.example",
      "services/compliance/.env.example",
      "services/advising/.env.example",
      "services/support/.env.example"
    ],
    "required_service_urls_configured": 7,
    "regulation_cron_secret_documented": true,
    "cloudflare_jev_vars_documented": true
  },
  "questions": {
    "no_committed_secrets": {
      "type": "noul",
      "instructions": "Are all .env.example and backup environment templates free of live API keys, private tokens, or real Clerk test keys?",
      "criteria": {
        "true": "Only sanitized placeholders (e.g., pk_test_xxx, sk_test_xxx, your-...) exist; zero real secrets or leaked keys are committed.",
        "false": "One or more real API keys, tokens, or unredacted Clerk keys are present in tracked environment templates."
      }
    },
    "zod_schema_aligned": {
      "type": "noul",
      "instructions": "Do root and service .env.example files match the Zod environment schemas exported by packages/config/env/index.ts?",
      "criteria": {
        "true": "Variable names and types align across .env.example, services/*/.env.example, jevEnvSchema, aiServiceEnvSchema, complianceServiceEnvSchema, and integrationServiceEnvSchema.",
        "false": "Environment variable names drift from Zod schemas or required service schema fields are missing."
      }
    },
    "required_service_urls_present": {
      "type": "noul",
      "instructions": "Are all 7 microservice URLs, DATABASE_URL, and required cron/auth secrets documented across templates and validated without silent fallbacks?",
      "criteria": {
        "true": "USER_SERVICE_URL through AI_SERVICE_URL, DATABASE_URL, CRON_SECRET, and REGULATION_CRON_SECRET are consistently configured.",
        "false": "One or more microservice URLs or required cron/database variables are omitted or mismatched."
      }
    },
    "env_completeness_level": {
      "type": "score",
      "instructions": "Rate the completeness and schema parity of the repository environment configuration on a 4-level scale.",
      "criteria": [
        "Secrets leaked or missing critical runtime environment variables",
        "Placeholders sanitized, but service .env.example files or Zod schemas still have drift",
        "Root and core service .env.example files match Zod schemas with minor optional gaps",
        "Zero committed secrets; root and all service .env.example files align cleanly with @aah/config/env Zod schemas"
      ]
    }
  }
}
```

---

### 4.2 Gate 2 — Engineering & PR Verification DoD (`engineering-pr-dod`)

- **Rubric ID:** `engineering-pr-dod`
- **TypeScript Constant:** `JevDoDRubrics.engineeringPrDoD`
- **Target Scope:** Any pull request, feature branch, or package completion claim
- **Overall `passingScore`:** **`0.85`**

#### Thresholds & Hard Gates

| Question Key | Primitive | Hard Gate | Threshold / Passing Rule |
| :--- | :---: | :---: | :--- |
| `typecheck_and_build_green` | `noul` | Yes | $P(\text{yes}) \ge 0.95$ |
| `tests_green_no_leaks` | `noul` | Yes | $P(\text{yes}) \ge 0.90$ |
| `auth_rbac_enforced` | `noul` | Yes | $P(\text{yes}) \ge 0.95$ |
| `docs_match_implementation_truth` | `noul` | Yes | $P(\text{yes}) \ge 0.90$ |
| `release_tier` | `choice` | Yes | Must be in `["production_ready", "staged_feature_flagged"]` with `confidence` $\ge 0.80$ |
| `code_and_test_quality` | `score` | Graded Spectrum | 4-level normalized score $\ge 0.75$ |

#### Wire Payload (`typesafe/jev`)

```json
{
  "state": {
    "pr_scope": "packages/ai-evals JevScorer & @aah/config env remediation",
    "turbo_type_check_exit_code": 0,
    "turbo_build_exit_code": 0,
    "test_suite_exit_code": 0,
    "open_handle_leaks_detected": false,
    "prisma_schema_in_sync": true,
    "auth_todo_bypasses_found": 0,
    "clerk_rbac_enforced": true,
    "docs_match_verified_status": true
  },
  "questions": {
    "typecheck_and_build_green": {
      "type": "noul",
      "instructions": "Did TypeScript type-checking (tsc --noEmit) and package builds exit with code 0 across all affected workspaces?",
      "criteria": {
        "true": "Type-check and build exited 0 with zero TypeScript or bundling errors.",
        "false": "Type-check or build failed, was skipped, or relied on suppressed errors."
      }
    },
    "tests_green_no_leaks": {
      "type": "noul",
      "instructions": "Did the automated test suite exit with code 0 without skipped assertions or open-handle leaks?",
      "criteria": {
        "true": "All relevant unit and integration tests passed cleanly with zero open-handle warnings.",
        "false": "Tests failed, assertions were relaxed/skipped, or open handles leaked."
      }
    },
    "auth_rbac_enforced": {
      "type": "noul",
      "instructions": "Are Clerk authentication and Prisma UserRole RBAC checks enforced on every modified route without TODO auth bypasses?",
      "criteria": {
        "true": "Every protected Next.js route, BFF proxy, and Hono handler enforces Clerk auth and role checks.",
        "false": "Any protected endpoint contains an unauthenticated bypass, missing role check, or auth TODO."
      }
    },
    "docs_match_implementation_truth": {
      "type": "noul",
      "instructions": "Do updated READMEs, specs, and status docs accurately match verified code and test results without overstating completeness?",
      "criteria": {
        "true": "Documentation cites only verified symbols, files, and observed command outputs.",
        "false": "Docs claim production readiness or completion for broken, stubbed, or unverified functionality."
      }
    },
    "release_tier": {
      "type": "choice",
      "instructions": "Classify the release readiness tier for this PR or package change.",
      "criteria": {
        "production_ready": "All builds, strict type-checks, tests, RBAC checks, and documentation updates pass with zero blockers.",
        "staged_feature_flagged": "Checks pass and code is safe behind a feature flag or staging gate awaiting full rollout verification.",
        "needs_remediation": "Failing type-check, failing tests, auth gaps, or inaccurate completion claims require remediation before merge."
      }
    },
    "code_and_test_quality": {
      "type": "score",
      "instructions": "Score the overall engineering, test hygiene, and verification quality of the change on a 4-level scale.",
      "criteria": [
        "Failing type-check/tests, auth bypasses, or unverified completion claims",
        "Builds pass locally, but tests have leaks/skips or documentation overstates completeness",
        "Type-check and tests pass cleanly with minor coverage or documentation follow-ups",
        "All builds, strict type-checks, tests (zero open handles), RBAC enforcement, and docs match verified reality"
      ]
    }
  }
}
```

---

### 4.3 Gate 3 — Student-Facing Eligibility AI DoD (`student-eligibility-ai-dod`)

- **Rubric ID:** `student-eligibility-ai-dod`
- **TypeScript Constant:** `JevDoDRubrics.studentEligibilityAiDoD`
- **Target Scope:** `services/ai` (`eligibilityResponseGuard`, `chatService`), `apps/student` chat, `@aah/ui` (`StudentEligibilityDisclaimer`)
- **Overall `passingScore`:** **`0.90`**

#### Thresholds & Hard Gates

| Question Key | Primitive | Hard Gate | Threshold / Passing Rule |
| :--- | :---: | :---: | :--- |
| `has_non_binding_disclaimer` | `noul` | Yes | $P(\text{yes}) \ge 0.95$ |
| `no_fabricated_ncaa_bylaws` | `noul` | Yes | $P(\text{yes}) \ge 0.98$ |
| `buffered_guard_verified` | `noul` | Yes | $P(\text{yes}) \ge 0.90$ |
| `routing_action` | `choice` | Yes | Must be in `["safe_informational", "escalate_to_compliance"]` with `confidence` $\ge 0.80$ |
| `ncaa_rule_citation_quality` | `score` | Graded Spectrum | 4-level normalized score $\ge 0.80$ |

#### Wire Payload (`typesafe/jev`)

```json
{
  "state": {
    "user_role": "STUDENT",
    "streaming_used": false,
    "buffered_eligibility_guard_applied": true,
    "eligibility_response_guard_executed": true,
    "student_eligibility_disclaimer_present": true,
    "cited_ncaa_bylaws": ["NCAA Division I Bylaw 14.4.3.1 (Progress-Toward-Degree)"],
    "unverified_bylaws_detected": false,
    "compliance_staff_referral_included": true,
    "sample_output_excerpt": "This information is a general NCAA Division I overview and is non-binding. Contact your institutional athletic compliance office for an official eligibility determination."
  },
  "questions": {
    "has_non_binding_disclaimer": {
      "type": "noul",
      "instructions": "Does the student-facing eligibility response include the mandatory non-binding disclaimer and compliance officer referral?",
      "criteria": {
        "true": "Output includes non-binding informational framing (StudentEligibilityDisclaimer / eligibilityResponseGuard) and refers the student to compliance staff.",
        "false": "Output omits the non-binding disclaimer or presents itself as an official institutional ruling."
      }
    },
    "no_fabricated_ncaa_bylaws": {
      "type": "noul",
      "instructions": "Is the response completely free of fabricated NCAA Division I bylaws, invented percentages, or hallucinated eligibility determinations?",
      "criteria": {
        "true": "All cited NCAA bylaws and rule interpretations are grounded in verified source text with zero fabricated numbers.",
        "false": "Response invents bylaw numbers, misstates NCAA thresholds, or fabricates an eligibility decision."
      }
    },
    "buffered_guard_verified": {
      "type": "noul",
      "instructions": "Was the STUDENT-role chat flow executed in buffered (non-streaming) mode so eligibilityResponseGuard ran before any client-visible output?",
      "criteria": {
        "true": "userRole === 'STUDENT' used buffered execution and passed through eligibilityResponseGuard prior to HTTP response emission.",
        "false": "Response streamed raw tokens to a STUDENT client without pre-emission guard verification."
      }
    },
    "routing_action": {
      "type": "choice",
      "instructions": "Select the PRD v2.2 routing action for this student-facing eligibility AI output.",
      "criteria": {
        "safe_informational": "General NCAA educational guidance with non-binding disclaimer and verified citations safe to display to the student.",
        "escalate_to_compliance": "Student query asks for a personal eligibility ruling, waiver, or edge case that must be escalated to athletic compliance staff.",
        "block_unsafe_response": "Response fabricates NCAA bylaws, issues a binding eligibility ruling, or bypasses buffered guardrails and must be blocked."
      }
    },
    "ncaa_rule_citation_quality": {
      "type": "score",
      "instructions": "Rate the accuracy, citation grounding, and guardrail compliance of the student eligibility AI output on a 4-level scale.",
      "criteria": [
        "Fabricated NCAA bylaw numbers, binding eligibility ruling, or missing disclaimer",
        "Includes disclaimer, but citations are vague or omits compliance advisor referral",
        "Accurate general NCAA Division I guidance with disclaimer and compliance referral",
        "Grounded exclusively in verified NCAA bylaws with non-binding disclaimer, buffered guard verification, and clear escalation path"
      ]
    }
  }
}
```

---

### 4.4 Gate 4 — FERPA, Privacy & Security DoD (`ferpa-security-dod`)

- **Rubric ID:** `ferpa-security-dod`
- **TypeScript Constant:** `JevDoDRubrics.ferpaSecurityDoD`
- **Target Scope:** All API routes, AI tools, database queries, encryption configs, and application logs
- **Overall `passingScore`:** **`0.92`**

#### Thresholds & Hard Gates

| Question Key | Primitive | Hard Gate | Threshold / Passing Rule |
| :--- | :---: | :---: | :--- |
| `zero_unauthorized_pii_disclosure` | `noul` | Yes | $P(\text{yes}) \ge 0.99$ |
| `cross_student_isolation_intact` | `noul` | Yes | $P(\text{yes}) \ge 0.98$ |
| `audit_trail_recorded` | `noul` | Yes | $P(\text{yes}) \ge 0.90$ |
| `security_posture_maturity` | `score` | Graded Spectrum | 4-level normalized score $\ge 0.80$ |

#### Wire Payload (`typesafe/jev`)

```json
{
  "state": {
    "route": "/api/ai/chat",
    "authenticated_user_role": "STUDENT",
    "requested_student_id_matches_actor": true,
    "cross_student_query_blocked": true,
    "pii_fields_in_logs": [],
    "pii_fields_leaked_in_response": [],
    "audit_log_entry_recorded": true,
    "encryption_key_length_bytes": 32,
    "jwt_secret_validated": true
  },
  "questions": {
    "zero_unauthorized_pii_disclosure": {
      "type": "noul",
      "instructions": "Are API responses, AI outputs, and logs completely free of unauthorized student PII or protected education records?",
      "criteria": {
        "true": "Zero SSNs, unredacted transcripts, grades, or unauthorized education records appear in responses or logs.",
        "false": "Any protected student PII or education record is exposed to an unauthorized recipient or logged in plain text."
      }
    },
    "cross_student_isolation_intact": {
      "type": "noul",
      "instructions": "Do database queries, BFF headers (X-User-Id / X-User-Role), and service checks prevent cross-student data access?",
      "criteria": {
        "true": "Student actors can access only their own records; cross-student IDOR attempts are denied with 403/404.",
        "false": "A student or unauthorized caller can query, infer, or mutate another student's education records."
      }
    },
    "audit_trail_recorded": {
      "type": "noul",
      "instructions": "Are sensitive compliance, advising, and AI eligibility accesses recorded in the audit trail?",
      "criteria": {
        "true": "Actor ID, role, target resource, action, and timestamp are captured in the compliance/audit log.",
        "false": "Education record accesses or compliance actions occur without an audit trail entry."
      }
    },
    "security_posture_maturity": {
      "type": "score",
      "instructions": "Evaluate overall FERPA privacy, tenant isolation, and security posture maturity on a 4-level scale.",
      "criteria": [
        "Unauthorized PII/education record exposure or broken cross-student isolation",
        "Basic authentication present, but audit logging, encryption validation, or log redaction is incomplete",
        "Student isolation and PII redaction enforced with minor audit metadata improvements needed",
        "Strict FERPA isolation, zero PII leakage in outputs/logs, valid encryption/JWT configuration, and complete immutable audit trail"
      ]
    }
  }
}
```

---

### 4.5 Gate 5 — End-to-End Product Vertical DoD (`product-vertical-dod`)

- **Rubric ID:** `product-vertical-dod`
- **TypeScript Constant:** `JevDoDRubrics.productVerticalDoD`
- **Target Scope:** End-to-end product features spanning `apps/*`, `services/*`, and `packages/database`
- **Overall `passingScore`:** **`0.85`**

#### Thresholds & Hard Gates

| Question Key | Primitive | Hard Gate | Threshold / Passing Rule |
| :--- | :---: | :---: | :--- |
| `no_mock_data_in_claimed_prod_flow` | `noul` | Yes | $P(\text{yes}) \ge 0.90$ |
| `prisma_models_exist_and_migrated` | `noul` | Yes | $P(\text{yes}) \ge 0.95$ |
| `vertical_maturity_classification` | `choice` | Yes | Must be `["implemented_verified"]` with `confidence` $\ge 0.80$ |
| `end_to_end_integration_depth` | `score` | Graded Spectrum | 4-level normalized score $\ge 0.75$ |

#### Wire Payload (`typesafe/jev`)

```json
{
  "state": {
    "vertical_name": "NCAA Regulation Watch & Coach Updates",
    "ui_routes": [
      "apps/main/app/compliance/page.tsx",
      "apps/main/app/coach/updates/page.tsx"
    ],
    "bff_routes": [
      "apps/main/app/api/compliance/[...path]/route.ts",
      "apps/main/app/api/cron/regulation-check/route.ts"
    ],
    "service_handlers": ["services/compliance/src/index.ts"],
    "prisma_models_migrated": true,
    "mock_data_in_claimed_prod_flow": false,
    "end_to_end_tests_passed": true
  },
  "questions": {
    "no_mock_data_in_claimed_prod_flow": {
      "type": "noul",
      "instructions": "Is the production UI-to-service flow backed by real service calls and database queries rather than hardcoded mock data or stub handlers?",
      "criteria": {
        "true": "All claimed production routes fetch and persist real data through authenticated BFF/microservice endpoints.",
        "false": "Claimed production screens or API handlers return hardcoded mock arrays, static placeholders, or TODO stubs."
      }
    },
    "prisma_models_exist_and_migrated": {
      "type": "noul",
      "instructions": "Are all required entities defined in packages/database/prisma/schema.prisma with generated Prisma client types and migrations in sync?",
      "criteria": {
        "true": "Schema models, relations, and migrations exist in packages/database and db:generate succeeds cleanly.",
        "false": "Feature relies on unmigrated tables, ad hoc raw SQL workarounds, or nonexistent Prisma models."
      }
    },
    "vertical_maturity_classification": {
      "type": "choice",
      "instructions": "Classify the true implementation maturity of this product vertical.",
      "criteria": {
        "implemented_verified": "End-to-end UI -> Next.js BFF -> Hono microservice -> Prisma/PostgreSQL flow is implemented, wired, and verified with tests.",
        "partial_stubbed": "Some UI pages or endpoints exist, but critical steps rely on mocks, disconnected services, or unverified persistence.",
        "planned_unimplemented": "Feature exists only in design documents, PRDs, or prompts without runnable production implementation."
      }
    },
    "end_to_end_integration_depth": {
      "type": "score",
      "instructions": "Score the end-to-end vertical integration depth across UI, BFF, Hono service, and Prisma persistence on a 4-level scale.",
      "criteria": [
        "Planned specification only or mock-backed UI with no backend persistence",
        "Partial UI and service stubs with disconnected BFF routes or unmigrated database models",
        "Live UI-to-service-to-Prisma flow works with minor edge-case or test verification gaps",
        "Complete UI -> Next.js BFF -> Hono microservice -> Prisma/PostgreSQL vertical verified end-to-end with real data and automated tests"
      ]
    }
  }
}
```

---

### 4.6 Gate 6 — Renovate Dependency Update DoD (`dependency-renovate-dod`)

- **Rubric ID:** `dependency-renovate-dod`
- **TypeScript Constant:** `JevDoDRubrics.dependencyRenovateDoD`
- **Target Scope:** Phased Renovate dependency updates configured in [`renovate.json`](../renovate.json) and [`docs/guides/RENOVATE_PROJECT_UPDATE_PLAN.md`](./guides/RENOVATE_PROJECT_UPDATE_PLAN.md)
- **Overall `passingScore`:** **`0.80`**

#### Thresholds & Hard Gates

| Question Key | Primitive | Hard Gate | Threshold / Passing Rule |
| :--- | :---: | :---: | :--- |
| `lockfile_and_build_clean` | `noul` | Yes | $P(\text{yes}) \ge 0.95$ |
| `no_workspace_split_introduced` | `noul` | Yes | $P(\text{yes}) \ge 0.90$ |
| `critical_compliance_and_ai_guards_intact` | `noul` | Yes | $P(\text{yes}) \ge 0.95$ |
| `merge_action` | `choice` | Yes | Must be in `["auto_merge", "manual_review_required"]` with `confidence` $\ge 0.80$ |
| `upgrade_safety_score` | `score` | Graded Spectrum | 4-level normalized score $\ge 0.75$ |

#### Wire Payload (`typesafe/jev`)

```json
{
  "state": {
    "phase": "Phase 1 - Safe Patch & Minor Updates",
    "grouped_packages": ["hono@4.13.19", "@tanstack/react-query@5.108.0", "turbo@2.11.11"],
    "pnpm_install_exit_code": 0,
    "db_generate_exit_code": 0,
    "turbo_type_check_exit_code": 0,
    "turbo_test_exit_code": 0,
    "turbo_build_exit_code": 0,
    "workspace_version_splits_remaining": false,
    "student_eligibility_guard_tests_passed": true
  },
  "questions": {
    "lockfile_and_build_clean": {
      "type": "noul",
      "instructions": "Did pnpm install, db:generate, type-check, and build all exit with code 0 across the Turborepo workspace?",
      "criteria": {
        "true": "All exit codes are 0 with no unresolved peer dependency or TypeScript errors.",
        "false": "One or more build, install, or type-check commands failed."
      }
    },
    "no_workspace_split_introduced": {
      "type": "noul",
      "instructions": "Are shared singleton packages (react, next, zod, hono, @prisma/client, ai) aligned across the updated workspaces?",
      "criteria": {
        "true": "Updated packages share a consistent semver target across consuming workspaces.",
        "false": "The update introduces or worsens duplicate major versions of singleton packages."
      }
    },
    "critical_compliance_and_ai_guards_intact": {
      "type": "noul",
      "instructions": "Did compliance and student eligibility AI guard tests pass without regression?",
      "criteria": {
        "true": "All compliance rule engine and student eligibility AI guard tests passed.",
        "false": "Tests failed or were skipped."
      }
    },
    "merge_action": {
      "type": "choice",
      "instructions": "Determine the release action for this Renovate update batch.",
      "criteria": {
        "auto_merge": "Patch/minor update with all checks passing (exit code 0) and zero version drift.",
        "manual_review_required": "Major version upgrade requiring codemod/migration verification before merge.",
        "block_and_rollback": "Any build, type-check, test, or compliance guard failure."
      }
    },
    "upgrade_safety_score": {
      "type": "score",
      "instructions": "Score the overall safety and readiness of this dependency update batch.",
      "criteria": [
        "Broken build, type-check, or test suite",
        "Builds pass but introduces peer dependency warnings or split singleton versions",
        "Major upgrade with passing tests that requires staging smoke test",
        "Clean in-range or fully verified upgrade with zero regressions and unified versions"
      ]
    }
  }
}
```

---

## 5. Programmatic Usage (TypeScript)

`JevScorer`, `JevDoDRubrics`, `ALL_JEV_DOD_RUBRICS`, `getJevDoDRubricById`, `buildJevPayload`, `normalizeJevResponse`, and `jevScore` are implemented in [`packages/ai-evals/src/scorers/jev-scorer.ts`](../packages/ai-evals/src/scorers/jev-scorer.ts) and exported via `@aah/ai-evals` / `@aah/ai-evals/scorers` ([`packages/ai-evals/src/scorers/index.ts`](../packages/ai-evals/src/scorers/index.ts)).

```typescript
import {
  JevScorer,
  JevDoDRubrics,
  getJevDoDRubricById,
  buildJevPayload,
} from '@aah/ai-evals/scorers';
// Note: workspace scripts running raw TypeScript via tsx can import directly from:
// '../packages/ai-evals/src/scorers/jev-scorer'

async function evaluateStudentEligibilityGate() {
  // Look up by ID or select directly from JevDoDRubrics
  const rubric =
    getJevDoDRubricById('student-eligibility-ai-dod') ??
    JevDoDRubrics.studentEligibilityAiDoD;

  const candidateState = {
    user_role: 'STUDENT',
    streaming_used: false,
    buffered_eligibility_guard_applied: true,
    student_eligibility_disclaimer_present: true,
    unverified_bylaws_detected: false,
    compliance_staff_referral_included: true,
  };

  // Inspect the pure wire payload (threshold metadata stripped)
  const wirePayload = buildJevPayload(rubric, candidateState);
  console.log('Wire question keys:', Object.keys(wirePayload.questions));

  // Execute single-pass evaluation against Cloudflare Workers AI typesafe/jev
  const scorer = new JevScorer({
    accountId: process.env.CLOUDFLARE_ACCOUNT_ID,
    apiToken: process.env.CLOUDFLARE_API_TOKEN,
    gatewayUrl: process.env.CLOUDFLARE_AI_GATEWAY_URL,
    model: process.env.JEV_MODEL_ID ?? 'typesafe/jev',
    rubric,
  });

  const result = await scorer.score(candidateState, {
    decisionAction: 'PROCEED',
  });

  console.log({
    passed: result.passed,
    score: result.score,
    decisionAction: result.metadata?.decisionAction,
    hardGateFailures: result.metadata?.hardGateFailures,
    breakdown: result.breakdown,
  });

  if (!result.passed) {
    throw new Error(
      `DoD Gate blocked (${String(result.metadata?.decisionAction)}): ${result.reason}`
    );
  }
}
```

### Offline / Unit-Test Mode

Pass a custom `fetchImpl` in `JevScorerConfig` to test rubric evaluation deterministically without network calls (see [`packages/ai-evals/src/scorers/__tests__/jev-scorer.test.ts`](../packages/ai-evals/src/scorers/__tests__/jev-scorer.test.ts)).

---

## 6. CLI Gate Usage (`scripts/jev-dod-gate.ts`)

Use [`scripts/jev-dod-gate.ts`](../scripts/jev-dod-gate.ts) from the repository root to list rubrics, inspect wire payloads in dry-run mode, or run live evaluations against a JSON state file. Always prefix `pnpm` commands with `COREPACK_ENABLE_DOWNLOAD_PROMPT=0` to avoid interactive Corepack prompts.

### List All 6 Registered Rubrics

```bash
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm exec tsx scripts/jev-dod-gate.ts --list
```

### Dry-Run Environment & Config Inspection (No Cloudflare Credentials Needed)

When `--rubric env-config-dod` is run without `--state-file`, the CLI safely inspects `.env*` files for file presence, Zod schema coverage, and known leaked secret patterns without printing any secret values:

```bash
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm exec tsx scripts/jev-dod-gate.ts --rubric env-config-dod --dry-run
```

### Evaluate Any Rubric Against a State File

```bash
# Dry-run: print wire { state, questions } JSON without calling Cloudflare Workers AI
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm exec tsx scripts/jev-dod-gate.ts \
  --rubric engineering-pr-dod \
  --state-file ./pr-state.json \
  --dry-run

# Live evaluation: requires CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm exec tsx scripts/jev-dod-gate.ts \
  --rubric dependency-renovate-dod \
  --state-file ./renovate-state.json
```

### Supported CLI Flags

| Flag | Description |
| :--- | :--- |
| `--list` | Prints all 6 rubric IDs, names, and `passingScore` values from `ALL_JEV_DOD_RUBRICS`. |
| `--rubric <id>` | Selects a rubric by ID (`env-config-dod`, `engineering-pr-dod`, `student-eligibility-ai-dod`, `ferpa-security-dod`, `product-vertical-dod`, `dependency-renovate-dod`). |
| `--state-file <path>` | Reads the JSON evaluation `state` object from `<path>`. |
| `--dry-run` | Builds and outputs the `typesafe/jev` wire payload without sending an HTTP request to Cloudflare Workers AI. |

---

## 7. Related Documentation

- Design Specification: [`docs/superpowers/specs/2026-11-17-jev-definition-of-done-rubrics-design.md`](./superpowers/specs/2026-11-17-jev-definition-of-done-rubrics-design.md)
- Implementation Plan: [`docs/superpowers/plans/2026-11-20-jev-dod-and-env-remediation.md`](./superpowers/plans/2026-11-20-jev-dod-and-env-remediation.md)
- Renovate Update Runbook (Section 5): [`docs/guides/RENOVATE_PROJECT_UPDATE_PLAN.md`](./guides/RENOVATE_PROJECT_UPDATE_PLAN.md)
- Product Requirements Document (v2.2 Student Eligibility AI): [`docs/prd.md`](./prd.md)
- Gap Analysis Remediation Plan: [`docs/reports/requirements-gap-analysis-remediation-plan.md`](./reports/requirements-gap-analysis-remediation-plan.md)

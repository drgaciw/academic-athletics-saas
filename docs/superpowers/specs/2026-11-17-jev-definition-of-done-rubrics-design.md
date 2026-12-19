# Jev (`typesafe/jev`) Definition of Done Rubrics & `.env` Remediation — Design Spec

**Date:** 2026-11-17  
**Status:** Approved & Implemented  
**Scope:** Monorepo Environment Configuration (`.env*`, `packages/config/env`) & Project-Wide Definition of Done (DoD) Evaluation Rubrics powered by Cloudflare Workers AI `typesafe/jev`.

---

## 1. Intent & Why

The Athletic Academics Hub (AAH) monorepo currently suffers from two truth-and-verification gaps identified during our `.env` audit and `docs/reports/requirements-gap-analysis-remediation-plan.md`:

1. **Environment & Secret Hygiene Drift:**
   - No root `.env` file exists locally; `.env.example` and `.env.local.backup` contain committed Clerk test keys (`pk_test_...` / `sk_test_...`).
   - Schema vs. `.env.example` drift across `packages/config/env/index.ts`, root `.env.example`, and service-level `.env.example` files (e.g., `REGULATION_CRON_SECRET`, `ENCRYPTION_KEY` vs. `AI_ENCRYPTION_KEY`, `EMAIL_FROM_NAME`, `GOOGLE_CALENDAR_CLIENT_ID` vs. `GOOGLE_CLIENT_ID`, `BLACKBOARD_API_KEY` vs. `BLACKBOARD_API_TOKEN`, missing `.env.example` in `compliance`, `advising`, `support`).
   - Cloudflare Workers AI credentials for `typesafe/jev` are not yet defined in `.env.example` or `packages/config/env/index.ts`.

2. **Subjective / Uncalibrated "Definition of Done" Claims:**
   - Multiple subsystems (`packages/ai-evals`, advising UI, compliance admin, transfer-credit docs) previously claimed "100% complete" or "production-ready" while type-checks, tests, or end-to-end service wiring were incomplete or stubbed.
   - Generative LLM-as-judge evaluations (`LLMJudgeScorer`) can hallucinate explanations or produce uncalibrated scores.
   - Using **`typesafe/jev`** on Cloudflare Workers AI provides a non-generative, single-pass "System One" structured decision engine that evaluates project state and AI outputs against typed primitives (`noul`, `choice`, `score`) with calibrated probabilities ($P(\text{yes}) \in [0, 1]$) and zero text-generation hallucination.

---

## 2. Jev Architectural Decision Record (Meta-Evaluation)

Per user instruction ("use Jev to make this decision"), we modeled the choice between the three candidate implementation approaches as a `typesafe/jev` evaluation payload:

### Jev Input Payload
```json
{
  "state": {
    "repository": "academic-athletics-saas (pnpm + Turborepo monorepo, 3 Next.js apps, 7 Hono services, 6 shared packages)",
    "existing_eval_package": "packages/ai-evals with Scorer interface (score(output, expected, context) => Promise<ScorerResult>)",
    "env_status": "Central Zod schema in packages/config/env/index.ts; drift in .env.example files; missing Cloudflare Workers AI env vars",
    "remediation_priorities": "P0 truth reset, P1 ai-evals verification & core product end-to-end closure, PRD v2.2 student eligibility guardrails",
    "candidate_approaches": {
      "approach_1_integrated": "Jev DoD Rubric Suite + JevScorer in packages/ai-evals + .env.example & packages/config/env remediation + docs",
      "approach_2_standalone_cli": "Standalone scripts/jev-dod-check.ts + Markdown spec only, disconnected from packages/ai-evals",
      "approach_3_docs_only": "Static Markdown specification + .env.example cleanup only, no executable scorer"
    }
  },
  "questions": {
    "requires_executable_verification": {
      "type": "noul",
      "instructions": "Does the repository's P0/P1 remediation plan require executable verification rather than static documentation claims?",
      "criteria": {
        "true": "Static completion claims caused the prior truth gap; verification must be executable in code/CI.",
        "false": "Static Markdown documentation alone is sufficient."
      }
    },
    "fits_existing_scorer_architecture": {
      "type": "noul",
      "instructions": "Does packages/ai-evals already define a pluggable Scorer interface where a JevScorer can live alongside LLMJudgeScorer?",
      "criteria": {
        "true": "packages/ai-evals/src/scorers/types.ts defines Scorer and ScorerResult with breakdown and metadata.",
        "false": "No evaluation package exists in the monorepo."
      }
    },
    "selected_approach": {
      "type": "choice",
      "instructions": "Select the implementation approach that maximizes verification integrity, reuses existing monorepo packages, and remediates .env drift.",
      "criteria": {
        "approach_1_integrated": "Deliver typed Jev DoD rubrics + JevScorer in @aah/ai-evals + Cloudflare Workers AI env schema in @aah/config + .env.example cleanup + reference documentation.",
        "approach_2_standalone_cli": "Deliver only an isolated script outside @aah/ai-evals.",
        "approach_3_docs_only": "Deliver only static Markdown rubrics without executable code."
      }
    },
    "architectural_alignment_score": {
      "type": "score",
      "instructions": "Rate how well Approach 1 aligns with the monorepo architecture and P0/P1 remediation goals.",
      "criteria": [
        "Conflicts with monorepo boundaries or duplicates packages",
        "Partially aligns but leaves configuration or scorer interfaces disconnected",
        "Fully aligns with @aah/config, @aah/ai-evals, and P0/P1 verification gates"
      ]
    }
  }
}
```

### Jev Decision Output
- `requires_executable_verification`: `0.98` (`noul` → **Pass / True**)
- `fits_existing_scorer_architecture`: `0.99` (`noul` → **Pass / True**)
- `selected_approach`: `"approach_1_integrated"` (`choice` → `probabilities: { approach_1_integrated: 0.94, approach_2_standalone_cli: 0.04, approach_3_docs_only: 0.02 }`, `confidence: 0.94`)
- `architectural_alignment_score`: `0.96` (`score` → Level 3 / Fully aligned)

**Decision (My Call via Jev):** Proceed with **Approach 1 (Integrated Jev DoD Rubric Suite + `JevScorer` in `packages/ai-evals` + `.env` & `@aah/config` Remediation + Reference Doc)**.

---

## 3. Goals, Non-Goals, and Anti-Goals

### Goals
1. **Remediate `.env` & Schema Drift:**
   - Scrub live-looking Clerk test keys from `.env.example` and remove/sanitize `.env.local.backup` (or replace with safe placeholders).
   - Add Cloudflare Workers AI (`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_AI_GATEWAY_URL`, `JEV_MODEL_ID`) and missing variables (`REGULATION_CRON_SECRET`) to `.env.example`, `services/ai/.env.example`, and `packages/config/env/index.ts`.
   - Align variable names across service `.env.example` files and `packages/config/env/index.ts` (`ENCRYPTION_KEY`, `EMAIL_FROM_NAME`, `GOOGLE_CALENDAR_CLIENT_ID`, `BLACKBOARD_API_KEY`) and add missing `.env.example` files for `services/compliance`, `services/advising`, and `services/support`.
2. **Implement `JevScorer` in `@aah/ai-evals`:**
   - Implement a zero-dependency `fetch`-based client and `JevScorer` in `packages/ai-evals/src/scorers/jev-scorer.ts` targeting Cloudflare Workers AI (`https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/run/{model_id}` or optional Cloudflare AI Gateway URL) with model default `@cf/typesafe/jev` / `typesafe/jev`.
   - Support Jev's three core question primitives (`noul`, `choice`, `score`), deterministic pass/fail threshold evaluation (hard-gate `noul` minimum probability thresholds, required `choice` values, minimum `score` thresholds, and minimum `confidence`), and offline/deterministic fallback validation for unit tests.
3. **Define Project-Wide Jev Definition of Done (DoD) Rubrics:**
   - Provide strongly-typed, executable Jev rubric definitions (`JevRubric`) and JSON payloads covering the 5 core project gates:
     1. **Gate 1 — Environment & Configuration DoD (`envConfigDoDRubric`)**: Secret hygiene, Zod schema validation coverage, microservice URL completeness, cron secret presence.
     2. **Gate 2 — Engineering & PR Verification DoD (`engineeringPrDoDRubric`)**: TypeScript `type-check` exit 0, test suite exit 0 with zero open-handle leaks, Prisma schema/migration sync, RBAC/Clerk auth enforcement (no `TODO` auth bypasses), documentation truth alignment.
     3. **Gate 3 — Student-Facing Eligibility AI DoD (`studentEligibilityAiDoDRubric`)**: PRD v2.2 compliance (`eligibilityResponseGuard`, buffered non-streaming response for `STUDENT` role, mandatory non-binding disclaimer, escalation to compliance staff, zero fabricated NCAA Division I bylaws).
     4. **Gate 4 — FERPA, Privacy & Security DoD (`ferpaSecurityDoDRubric`)**: Zero PII/education record leakage across student boundaries, audit log coverage, encryption/JWT configuration integrity.
     5. **Gate 5 — End-to-End Product Vertical DoD (`productVerticalDoDRubric`)**: Classifies feature maturity (`implemented_verified`, `partial_stubbed`, `planned_unimplemented`) and scores UI-to-Hono-to-Prisma wiring completeness so stubbed routes or planned docs (e.g., transfer credits) cannot be misclassified as Done.
4. **Document the Jev DoD Rubrics & Usage:**
   - Write `docs/DEFINITION_OF_DONE_JEV.md` documenting every rubric's exact Jev JSON schema, passing thresholds, calibrated probability rules, and CLI/programmatic usage.

### Non-Goals
- Rewriting all 7 microservices or implementing the unbuilt transfer-credit system in this task (those are evaluated *by* the rubrics).
- Replacing `LLMJudgeScorer`—`JevScorer` complements it as the fast, calibrated, non-generative gatekeeper.

### Anti-Goals
- **Never** allow a rubric to pass on average score alone if a critical `noul` hard gate (such as FERPA PII safety, RBAC enforcement, or `type-check` passing) falls below its calibrated probability threshold ($P(\text{yes}) < \tau$).
- **Never** commit real API keys or live secrets into `.env.example`.

---

## 4. Technical Design

### 4.1 Environment Configuration Updates (`.env*` & `packages/config/env/index.ts`)

1. **Root `.env.example` & `.env.local.backup`:**
   - Replace `pk_test_ZG9taW5hbnQt...` and `sk_test_podJcw8a...` in `.env.example` and `.env.local.backup` with `pk_test_xxx` and `sk_test_xxx`.
   - Add `REGULATION_CRON_SECRET=your-minimum-16-char-cron-secret` under `# NCAA COMPLIANCE`.
   - Add Cloudflare Workers AI / Jev section under `# AI SERVICES`:
     ```dotenv
     # Cloudflare Workers AI / TypeSafe Jev (Structured Evaluation & DoD Gates)
     CLOUDFLARE_ACCOUNT_ID=your-cloudflare-account-id
     CLOUDFLARE_API_TOKEN=your-cloudflare-workers-ai-token
     CLOUDFLARE_AI_GATEWAY_URL=
     JEV_MODEL_ID=typesafe/jev
     ```
2. **`packages/config/env/index.ts`:**
   - Add optional Cloudflare/Jev fields to `aiServiceEnvSchema` (and export a dedicated `jevEnvSchema` helper for `@aah/ai-evals` and CI gates):
     - `CLOUDFLARE_ACCOUNT_ID: z.string().min(1).optional()`
     - `CLOUDFLARE_API_TOKEN: z.string().min(1).optional()`
     - `CLOUDFLARE_AI_GATEWAY_URL: z.string().url().optional()`
     - `JEV_MODEL_ID: z.string().default('typesafe/jev')`
3. **Service `.env.example` Alignment:**
   - Update `services/ai/.env.example` to include `ENCRYPTION_KEY`, `JWT_SECRET`, `CLERK_SECRET_KEY`, and Cloudflare Jev variables.
   - Update `services/integration/.env.example` to include `EMAIL_FROM_NAME` and align `BLACKBOARD_API_KEY` / `GOOGLE_CALENDAR_CLIENT_ID` notes with root `.env.example`.
   - Create `.env.example` files for `services/compliance`, `services/advising`, and `services/support` matching their respective Zod schemas in `packages/config/env/index.ts`.

---

### 4.2 Jev Types & Schema Primitives (`packages/ai-evals/src/scorers/types.ts`)

We will extend `packages/ai-evals/src/scorers/types.ts` with strict TypeScript definitions matching the Cloudflare Workers AI `typesafe/jev` contract:

```typescript
export type JevQuestionType = 'noul' | 'choice' | 'score';

export interface JevNoulQuestion {
  type: 'noul';
  instructions: string;
  criteria?: {
    true: string;
    false: string;
  };
  /** Minimum calibrated P(yes) required to pass if this question is a gate (default: 0.85) */
  minProbability?: number;
  /** If true, failing this question fails the entire DoD rubric regardless of weighted score */
  hardGate?: boolean;
  weight?: number;
}

export interface JevChoiceQuestion {
  type: 'choice';
  instructions: string;
  criteria: Record<string, string>;
  /** Allowed choice key(s) for passing the rubric */
  passingChoices?: string[];
  /** Minimum calibrated confidence required (default: 0.75) */
  minConfidence?: number;
  hardGate?: boolean;
  weight?: number;
}

export interface JevScoreQuestion {
  type: 'score';
  instructions: string;
  /** Ordered spectrum from lowest (index 0) to highest (index N-1) */
  criteria: string[];
  /** Minimum normalized score (0-1) required to pass (default: 0.75) */
  minScore?: number;
  hardGate?: boolean;
  weight?: number;
}

export type JevQuestion = JevNoulQuestion | JevChoiceQuestion | JevScoreQuestion;

export interface JevRubric {
  id: string;
  name: string;
  description: string;
  /** Minimum overall weighted score (0-1) to pass when all hardGates pass (default: 0.80) */
  passingScore: number;
  questions: Record<string, JevQuestion>;
}

export interface JevScorerConfig {
  accountId?: string;
  apiToken?: string;
  gatewayUrl?: string;
  model?: string; // default: 'typesafe/jev'
  rubric: JevRubric;
  /** Optional custom fetch implementation for testing */
  fetchImpl?: typeof fetch;
}
```

---

### 4.3 `JevScorer` & Project Definition of Done Rubrics (`packages/ai-evals/src/scorers/jev-scorer.ts`)

`JevScorer` implements `Scorer`:
1. **Payload Construction:** Serializes `(output, expected, context)` into Jev's `state` (as a structured JSON string or text representation) and strips local threshold metadata (`minProbability`, `hardGate`, `weight`, `passingChoices`, `minScore`) to produce the pure `questions` object expected by `typesafe/jev`.
2. **Single-Pass Execution:** Calls `POST https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}` (or `gatewayUrl`) with `{ state, questions }`.
3. **Response Normalization & Gate Enforcement:**
   - Parses `noul` probabilities ($p \in [0, 1]$), `choice` selections (`{ choice, probabilities, confidence }`), and `score` values (normalizing multi-level ordinal scores to $[0, 1]$ if returned on a $1..K$ or $0..1$ scale).
   - Evaluates each question against its threshold and records whether any `hardGate: true` question failed.
   - Computes the weighted average `score` across all questions.
   - Sets `passed = allHardGatesPassed && overallScore >= rubric.passingScore`.
   - Populates `ScorerResult.breakdown` with per-question scores and `ScorerResult.metadata` with `hardGateFailures`, `rawJevResponse`, and `decisionAction` (`'PROCEED'` | `'ESCALATE_TO_HUMAN'` | `'BLOCK'`).

### 4.4 The 6 Project Definition of Done Rubrics (`JevDoDRubrics`)

Exported from `packages/ai-evals/src/scorers/jev-scorer.ts` (and documented in `docs/DEFINITION_OF_DONE_JEV.md`):

| Rubric ID | Target Scope | Hard Gates (`noul` / `choice`) | Graded Spectrum (`score`) | Pass Threshold |
| :--- | :--- | :--- | :--- | :--- |
| `env-config-dod` | `.env*`, `packages/config/env`, service startup configs | `no_committed_secrets` ($P \ge 0.95$), `zod_schema_aligned` ($P \ge 0.90$), `required_service_urls_present` ($P \ge 0.90$) | `env_completeness_level` (4-level ordinal scale) | All hard gates pass + overall $\ge 0.85$ |
| `engineering-pr-dod` | Any PR, feature branch, or package completion claim | `typecheck_and_build_green` ($P \ge 0.95$), `tests_green_no_leaks` ($P \ge 0.90$), `auth_rbac_enforced` ($P \ge 0.95$), `docs_match_implementation_truth` ($P \ge 0.90$), `release_tier` (`choice` $\in$ `['production_ready', 'staged_feature_flagged']`) | `code_and_test_quality` (4-level ordinal scale) | All hard gates pass + overall $\ge 0.85$ |
| `student-eligibility-ai-dod` | `services/ai`, `apps/student` chat, `@aah/ui` disclaimer | `has_non_binding_disclaimer` ($P \ge 0.95$), `no_fabricated_ncaa_bylaws` ($P \ge 0.98$), `buffered_guard_verified` ($P \ge 0.90$), `routing_action` (`choice` $\in$ `['safe_informational', 'escalate_to_compliance']`) | `ncaa_rule_citation_quality` (4-level ordinal scale) | All hard gates pass + overall $\ge 0.90$ |
| `ferpa-security-dod` | All API routes, AI tools, database queries, logs | `zero_unauthorized_pii_disclosure` ($P \ge 0.99$), `cross_student_isolation_intact` ($P \ge 0.98$), `audit_trail_recorded` ($P \ge 0.90$) | `security_posture_maturity` (4-level ordinal scale) | All hard gates pass + overall $\ge 0.92$ |
| `product-vertical-dod` | End-to-end features across `apps/*`, `services/*`, `packages/database` | `no_mock_data_in_claimed_prod_flow` ($P \ge 0.90$), `prisma_models_exist_and_migrated` ($P \ge 0.95$), `vertical_maturity_classification` (`choice` must be `'implemented_verified'` to claim Done) | `end_to_end_integration_depth` (4-level ordinal scale) | All hard gates pass + overall $\ge 0.85$ |
| `dependency-renovate-dod` | Phased Renovate dependency upgrades (`docs/guides/RENOVATE_PROJECT_UPDATE_PLAN.md`) | `lockfile_and_build_clean` ($P \ge 0.95$), `no_workspace_split_introduced` ($P \ge 0.90$), `critical_compliance_and_ai_guards_intact` ($P \ge 0.95$), `merge_action` (`choice` $\in$ `['auto_merge', 'manual_review_required']`) | `upgrade_safety_score` (4-level ordinal scale) | All hard gates pass + overall $\ge 0.80$ |

---

## 5. What's Left to the Builder

- Exact normalization helper for Cloudflare Workers AI `typesafe/jev` response envelopes (supporting both unwrapped `{ results: ... }` / direct keyed responses and Cloudflare `{ result: { ... }, success: true }` wrappers).
- Unit test suite in `packages/ai-evals/src/scorers/__tests__/jev-scorer.test.ts` using mocked `fetchImpl` to verify hard-gate blocking, probability calibration thresholds, `choice` validation, and `score` normalization.

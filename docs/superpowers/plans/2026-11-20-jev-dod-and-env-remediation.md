# Jev (`typesafe/jev`) DoD Rubrics, `.env` Remediation & Renovate Automation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the 6 executable Cloudflare Workers AI `typesafe/jev` Definition of Done (DoD) rubrics and `JevScorer` in `@aah/ai-evals`, remediate `.env*` secret hygiene and `@aah/config` schema drift, and operationalize `renovate.json` plus a runnable Jev DoD gate CLI.

**Architecture:** Fan out 4 parallel execution tracks with strictly disjoint file ownership: (1) environment & Zod config remediation in `.env*` and `packages/config/env/index.ts`, (2) `JevScorer`, typed primitives, 6 DoD rubrics, and Jest unit tests in `packages/ai-evals/src/scorers/`, (3) `docs/DEFINITION_OF_DONE_JEV.md` reference specification and spec status update, and (4) `renovate.json` plus `scripts/jev-dod-gate.ts` CLI runner. All `pnpm` invocations must prefix `COREPACK_ENABLE_DOWNLOAD_PROMPT=0` to avoid interactive Corepack download prompts.

**Tech Stack:** TypeScript, Zod, Jest (`ts-jest`), `tsx`, Cloudflare Workers AI (`typesafe/jev`), Renovate (`v44.251.0`), pnpm Turborepo monorepo.

**Spec:** [`docs/superpowers/specs/2026-11-17-jev-definition-of-done-rubrics-design.md`](../specs/2026-11-17-jev-definition-of-done-rubrics-design.md) and [`docs/guides/RENOVATE_PROJECT_UPDATE_PLAN.md`](../../guides/RENOVATE_PROJECT_UPDATE_PLAN.md)

## Global Constraints

- Always prefix `pnpm` commands with `COREPACK_ENABLE_DOWNLOAD_PROMPT=0`.
- Do NOT modify `package.json` or `pnpm-lock.yaml`, do NOT run `pnpm update -r`, and do NOT create git commits automatically.
- Put all new Jev scorer code in `packages/ai-evals/src/scorers/` (`types.ts`, `jev-scorer.ts`, `index.ts`, `__tests__/jev-scorer.test.ts`); do NOT modify legacy `src/scorers.ts` or `packages/ai-evals/tsconfig.json`.
- Align `.env.example` and `packages/config/env/index.ts` with actual runtime environment variables read in `services/integration/src/`, `services/compliance/src/`, `services/ai/src/`, and `apps/main/app/api/cron/regulation-check/route.ts`.
- Never commit real API keys or live secrets into `.env.example` or `.env.local.backup`, and never print secret values in CLI dry-run state summaries.
- Hard gates (`hardGate: true`) are non-compensatory: failing any hard gate (`noul` below `minProbability`, disallowed `choice` or below `minConfidence`, `score` below `minScore`) must fail the rubric regardless of weighted average score.

## Review Focus

- **Fail-closed transport/credential errors:** Missing `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_API_TOKEN`, HTTP non-2xx responses, malformed JSON, or `{ success: false }` envelopes from Cloudflare Workers AI must return `{ score: 0, passed: false, metadata: { decisionAction: 'BLOCK' } }` without throwing unhandled rejections.
- **Borderline calibration vs. hard block:** Probability/confidence values below threshold but `>= 0.50` (for allowed `choice` / `noul` / `score`) should produce `decisionAction: 'ESCALATE_TO_HUMAN'` rather than silently passing, whereas disallowed `choice`, missing question keys, or `< 0.50` on a hard gate must produce `'BLOCK'`.
- **Variable response envelopes:** `normalizeJevResponse` must support Cloudflare `{ success: true, result: ... }`, `{ results: ... }`, `{ answers: ... }`, and direct keyed `{ [questionKey]: ... }` responses.
- **Ordinal `score` scale normalization:** Handle both `[0, 1]` continuous probabilities and `1..K` ordinal index values without exceeding `[0, 1]`.
- **Zero-secret CLI inspection:** Running `scripts/jev-dod-gate.ts --rubric env-config-dod --dry-run` when no root `.env` exists must inspect `.env*` files for presence and known leaked-key patterns safely without crashing or printing any secret values.

---

### Task 1: Env & Config Remediation (`.env*` & `@aah/config`)

**Files:**
- Modify: `.env.example`
- Modify: `.env.local.backup`
- Modify: `packages/config/env/index.ts`
- Modify: `services/ai/.env.example`
- Modify: `services/integration/.env.example`
- Create: `services/compliance/.env.example`
- Create: `services/advising/.env.example`
- Create: `services/support/.env.example`

**Interfaces:**
- Produces: `jevEnvSchema`, `JevEnv`, extended `aiServiceEnvSchema`, extended `integrationServiceEnvSchema` in `packages/config/env/index.ts`

- [x] **Step 1:** Scrub live-looking Clerk test keys (`pk_test_ZG9taW5hbnQt...` → `pk_test_xxx`, `sk_test_podJcw8a...` → `sk_test_xxx`) in `.env.example` and `.env.local.backup`.
- [x] **Step 2:** Update `.env.example` with Cloudflare Workers AI / Jev variables (`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_AI_GATEWAY_URL`, `JEV_MODEL_ID=typesafe/jev`), `CRON_SECRET` + `REGULATION_CRON_SECRET`, and aligned integration names (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `BLACKBOARD_API_TOKEN`, `PARCHMENT_API_URL`, `NSC_API_URL`).
- [x] **Step 3:** Update `packages/config/env/index.ts` to export `jevEnvSchema` and `JevEnv`, extend `aiServiceEnvSchema` with optional Cloudflare/Jev vars, and extend `integrationServiceEnvSchema` with optional runtime integration vars.
- [x] **Step 4:** Update `services/ai/.env.example` and `services/integration/.env.example`, and create `services/compliance/.env.example`, `services/advising/.env.example`, and `services/support/.env.example` matching their respective Zod schemas.
- [x] **Step 5:** Verify `grep -nE "pk_test_ZG9t|sk_test_podJ" .env.example .env.local.backup` returns 0 matches, `COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm --filter @aah/config exec tsc --noEmit` exits 0, and `tsx` schema validation succeeds for all 6 affected Zod schemas.

---

### Task 2: `JevScorer`, 6 DoD Rubrics & TDD Tests (`packages/ai-evals/src/scorers/`)

**Files:**
- Modify: `packages/ai-evals/src/scorers/types.ts`
- Create: `packages/ai-evals/src/scorers/jev-scorer.ts`
- Modify: `packages/ai-evals/src/scorers/index.ts`
- Test: `packages/ai-evals/src/scorers/__tests__/jev-scorer.test.ts`

**Interfaces:**
- Consumes: `Scorer`, `ScorerResult`, `ScoringContext` from `packages/ai-evals/src/scorers/types.ts`
- Produces: `JevQuestionType`, `JevNoulQuestion`, `JevChoiceQuestion`, `JevScoreQuestion`, `JevQuestion`, `JevRubric`, `JevWireQuestion`, `JevPayload`, `JevDecisionAction`, `JevQuestionEvaluation`, `JevScorerConfig`, `JevScorer`, `jevScore`, `buildJevPayload`, `normalizeJevResponse`, `JevDoDRubrics`, `ALL_JEV_DOD_RUBRICS`, `getJevDoDRubricById`

- [x] **Step 1:** Add Jev types (`JevQuestionType`, `JevNoulQuestion`, `JevChoiceQuestion`, `JevScoreQuestion`, `JevQuestion`, `JevRubric`, `JevWireQuestion`, `JevPayload`, `JevDecisionAction`, `JevQuestionEvaluation`, `JevScorerConfig`) to `packages/ai-evals/src/scorers/types.ts`.
- [x] **Step 2:** Write failing TDD unit tests in `packages/ai-evals/src/scorers/__tests__/jev-scorer.test.ts` covering wire payload metadata stripping, Cloudflare and unwrapped response envelopes, non-compensatory hard gates, `ESCALATE_TO_HUMAN` vs `BLOCK`, ordinal `score` normalization, fail-closed errors/missing keys, and all 6 `ALL_JEV_DOD_RUBRICS`.
- [x] **Step 3:** Run Jest on `jev-scorer.test.ts` to confirm failure before implementation.
- [x] **Step 4:** Implement `buildJevPayload`, `normalizeJevResponse`, `JevScorer`, `jevScore`, `JevDoDRubrics` (`envConfigDoD`, `engineeringPrDoD`, `studentEligibilityAiDoD`, `ferpaSecurityDoD`, `productVerticalDoD`, `dependencyRenovateDoD`), `ALL_JEV_DOD_RUBRICS`, and `getJevDoDRubricById` in `packages/ai-evals/src/scorers/jev-scorer.ts` and re-export from `packages/ai-evals/src/scorers/index.ts`.
- [x] **Step 5:** Verify `COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm --filter @aah/ai-evals exec jest src/scorers/__tests__/ --no-coverage` passes all suites and `tsc --noEmit` on `src/scorers/{types,jev-scorer,index}.ts` exits 0.

---

### Task 3: Jev DoD Documentation & Spec Status Update

**Files:**
- Create: `docs/DEFINITION_OF_DONE_JEV.md`
- Modify: `docs/superpowers/specs/2026-11-17-jev-definition-of-done-rubrics-design.md`

**Interfaces:**
- Consumes: Rubric IDs, question keys, thresholds, and TypeScript API from Task 2; env var names from Task 1; CLI flags from Task 4

- [x] **Step 1:** Create `docs/DEFINITION_OF_DONE_JEV.md` covering `typesafe/jev` concepts, env setup, decision semantics (`PROCEED`, `ESCALATE_TO_HUMAN`, `BLOCK`), copy-pasteable JSON schemas for all 6 DoD rubrics (`env-config-dod`, `engineering-pr-dod`, `student-eligibility-ai-dod`, `ferpa-security-dod`, `product-vertical-dod`, `dependency-renovate-dod`), and TypeScript + CLI usage examples.
- [x] **Step 2:** Update `**Status:** Draft (Pending Approval)` → `**Status:** Approved & Implemented` in `docs/superpowers/specs/2026-11-17-jev-definition-of-done-rubrics-design.md`.
- [x] **Step 3:** Verify with `python3` that every JSON block in `docs/DEFINITION_OF_DONE_JEV.md` parses cleanly and all 6 rubric IDs are present.

---

### Task 4: Renovate Configuration & Jev DoD Gate CLI

**Files:**
- Create: `renovate.json`
- Create: `scripts/jev-dod-gate.ts`

**Interfaces:**
- Consumes: `JevScorer`, `ALL_JEV_DOD_RUBRICS`, `getJevDoDRubricById`, `buildJevPayload` from `../packages/ai-evals/src/scorers/jev-scorer`

- [x] **Step 1:** Create root `renovate.json` with the 13 `packageRules` from `docs/guides/RENOVATE_PROJECT_UPDATE_PLAN.md` Section 2.
- [x] **Step 2:** Create `scripts/jev-dod-gate.ts` supporting `--list`, `--rubric <id>`, `--state-file <path>`, and `--dry-run`, plus safe redacted `.env*` status collection when `--rubric env-config-dod` runs without `--state-file`.
- [x] **Step 3:** Validate `renovate.json` with Renovate's validator / JSON parser and confirm `scripts/jev-dod-gate.ts` type-checks cleanly.

---

### Task 5: Cross-Track Integration & Verification (Coordinator)

- [x] **Step 1:** Run `git status -s` to verify no unexpected edits to `package.json`, `pnpm-lock.yaml`, or `.agents/`.
- [x] **Step 2:** Run `@aah/config` type-check, `@aah/ai-evals` scorer Jest suite and strict `tsc --noEmit`, `scripts/jev-dod-gate.ts --list` and `--rubric env-config-dod --dry-run`, secret grep check, and `renovate.json` validation.
- [x] **Step 3:** Spot-check cross-file consistency across `docs/DEFINITION_OF_DONE_JEV.md`, `packages/ai-evals/src/scorers/jev-scorer.ts`, and `scripts/jev-dod-gate.ts`.

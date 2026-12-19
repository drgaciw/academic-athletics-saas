# Renovate Dependency Audit & Project Update Plan

**Generated With:** `/home/username01/.local/share/mise/installs/node/lts/bin/renovate` (`v44.251.0`, `--platform=local`)  
**Date:** 2026-12-19  
**Baseline Commit:** `6b4bc05` (post-upgrade baseline)  
**Target Monorepo:** Athletic Academics Hub (`pnpm@10.11.0` + `Turborepo`)

---

## 1. Executive Summary

Running Renovate (`v44.251.0`) locally against the post-upgrade baseline (`6b4bc05`) analyzed **29 manifest files** (**21 `npm`/`pnpm` manifests** including `pnpm-workspace.yaml` and **8 `.github/workflows/*.yml` files**). After aligning **8 internal npm range splits** and applying **40 patch updates** (plus the root `pnpm.overrides.ai` override), remaining npm update candidates dropped from **306 → 267** across **87 unique dependency tracks**:

| Metric | Prior Audit (`2026-11-17`) | Baseline `6b4bc05` (`2026-12-19`) | Post-Alignment (`after`) | Notes |
| :--- | :---: | :---: | :---: | :--- |
| **Total `npm`/`pnpm` Manifests Scanned** | 21 | 21 | 21 | Root + 3 `apps/*` + 7 `packages/*` + 7 `services/*` + `workflows/` + `.claude-exports/` + `pnpm-workspace.yaml` |
| **Total GitHub Actions Workflows Scanned** | 7 | 8 | 8 | `.github/workflows/*.yml` (looked up via authenticated `gh` CLI; 51 deps extracted) |
| **Total `npm` Update Candidates** | 286 | 306 | **267** | Across all workspace manifests |
| **Patch Updates (`[patch]`)** | 42 | 41 | **2** | Both remaining are in standalone `workflows/package.json` (stale `workflows/package-lock.json`) |
| **Minor Updates (`[minor]`)** | 70 | 150 | **150** | Backward-compatible feature & DX updates |
| **Major Updates (`[major]`)** | 174 | 115 | **115** | Remaining major upgrades (e.g., AI SDK 7 / `@ai-sdk/*` 4, Hono 5, ESLint 10, Zod 4 already done) |
| **GitHub Actions Major Updates** | *unscanned* | 32 | **32** | 10 unique action/runtime tracks across 7 workflow files |
| **Internal npm Range Splits** | 5 critical | 8 minor | **0** | All 8 minor splits unified across workspace manifests |

### Resolved Critical Monorepo Version Splits (Baseline `6b4bc05`)

All major ecosystem splits flagged in the November 2026 audit are now **resolved**:

- **`next` / `eslint-config-next`:** Unified on `16.2.6` (4 apps/packages for `next`, 5 including `packages/config` for `eslint-config-next`).
- **`react` / `react-dom`:** Unified on `19.2.6` across all consuming apps and packages (with `@types/react` / `@types/react-dom` on `^19.2.0`).
- **`tailwindcss` / `@tailwindcss/postcss`:** Unified on Tailwind v4 (`^4.3.5` across all 4 workspace manifests; `workflows/package.json` remains on `^4.3.0` / locked `4.1.17` outside the pnpm workspace).
- **`eslint`:** Unified on `^9.39.5` across all 6 manifests (`workflows/package-lock.json` still locks `9.39.1`).
- **`ai` & AI SDK Providers (`v3` vs. `v5` split resolved):** Unified on `ai@^6.0.351` (plus root `pnpm.overrides.ai`), `@ai-sdk/openai@^3.0.150`, `@ai-sdk/anthropic@^3.0.148`, and `@ai-sdk/react@^3.0.354`.
- **`@types/node` (`v20` vs. `v22` split resolved):** Unified on `^22.8.6` across all 17 workspace manifests (`workflows/package-lock.json` still locks `20.19.24`).
- **Other major migrations already completed in `6b4bc05`:**
  - `prisma` & `@prisma/client`: `^7.8.0` (with `@prisma/adapter-pg@^7.8.0`)
  - `@clerk/nextjs`: `^7.4.1` & `@clerk/backend`: `^3.4.13` (keeping `@clerk/shared@^4.15.0` pin)
  - `zod`: `^4.4.3` (13 manifests)
  - `jest` / `jest-environment-node` / `jest-environment-jsdom`: `^30.4.1` (`@types/jest@^30.0.0`)
  - `vitest`: `^4.1.12`
  - `pnpm`: `packageManager: "pnpm@10.11.0"` & `engines.pnpm: ">=10.11.0"`

### Completed Range Alignments & Patch Updates (2026-12-19)

#### 8 Aligned Internal npm Range Splits (0 remaining)
| Package | Updated Manifest(s) | Alignment |
| :--- | :--- | :--- |
| `node` (`engines`) | `.claude-exports/npm-package/package.json` | `>=18.0.0` → `>=20.19.0` (matches all 9 others) |
| `lint-staged` | root `package.json` | `^15.5.2` → `^16.2.7` (matches `packages/auth`) |
| `hono` (`peerDependencies`) | `packages/auth/package.json` | `^4.0.0` → `^4.7.11` (matches all 9 `dependencies`) |
| `@clerk/nextjs` (`peerDependencies`) | `packages/ui/package.json` | `>=7.0.0` → `^7.4.1` (matches all 4 `dependencies`) |
| `date-fns` | `services/compliance/package.json` | `^3.0.0` → `^3.6.0` (matches all 4 others) |
| `tsup` | `services/{advising,compliance,integration,monitoring,support}/package.json` | `^8.0.0` → `^8.3.5` (matches 3 others) |
| `tsx` | `services/{advising,compliance,integration,monitoring,support}/package.json` | `^4.7.0` → `^4.19.1` (matches 3 others) |
| `pnpm` (`engines`) | root `package.json` | `>=10.0.0` → `>=10.11.0` (matches `packageManager: "pnpm@10.11.0"`) |

#### 40 Applied Patch Updates (`:preserveSemverRanges`, + root `pnpm.overrides.ai`)
- **Tailwind / CSS / PostCSS:** `@tailwindcss/postcss` `^4.3.0` → `^4.3.5` (3), `tailwindcss` `^4.3.0` → `^4.3.5` (4), `postcss` `^8.5.6` → `^8.5.35` (3)
- **Linting & Testing:** `eslint` `^9.39.0` → `^9.39.5` (6), `@eslint/js` `^9.39.0` → `^9.39.5` (1), `ts-jest` `^29.4.0` → `^29.4.15` (6), `vitest` `^4.1.6` → `^4.1.12` (1), `@testing-library/react` `^16.3.0` → `^16.3.3` (1)
- **Vercel AI SDK v6 & Providers v3:** `ai` `^6.0.191` → `^6.0.351` (5 + root `pnpm.overrides.ai`), `@ai-sdk/openai` `^3.0.65` → `^3.0.150` (5), `@ai-sdk/anthropic` `^3.0.65` → `^3.0.148` (3), `@ai-sdk/react` `^3.0.193` → `^3.0.354` (1)
- **Realtime:** `pusher` `^5.2.0` → `^5.3.4` (1; previously locked at `5.3.3`)

#### 2 Remaining Patch Entries (Standalone `workflows/` Only)
Both remaining `[patch]` entries in `renovate-report-after.json` are isolated to the standalone non-workspace `workflows/package.json` due to its stale May 19 `workflows/package-lock.json` (not touched via `npm`):
1. `workflows/package.json` `@types/node`: `^22.8.6` (locked `20.19.24`) — Renovate proposes downgrading to `^20.19.24` (`20.19.43`); **intentionally skipped**.
2. `workflows/package.json` `eslint`: already bumped to `^9.39.5` in `package.json`, still locked at `9.39.1` in `workflows/package-lock.json`.

*(Changes applied across 17 `package.json` files + `pnpm-lock.yaml`; `pnpm install` exited 0 and regenerated Prisma Client 7.8.0. Kept `@clerk/shared@^4.15.0` pin.)*

---

## 2. Repository `renovate.json` Configuration

The repository root contains [`renovate.json`](../../renovate.json) with `:preserveSemverRanges`, atomic package groups, and major-update holds for `typescript` (7.x) and `@types/node` (26.x):

```json
{
  "$schema": "https://docs.renovatebot.com/renovate-schema.json",
  "extends": [
    "config:recommended",
    ":preserveSemverRanges"
  ],
  "packageRules": [
    {
      "groupName": "Next.js & ESLint Config Next",
      "matchPackageNames": ["next", "eslint-config-next"]
    },
    {
      "groupName": "React & React DOM (Runtime + Types)",
      "matchPackageNames": ["react", "react-dom", "@types/react", "@types/react-dom"]
    },
    {
      "groupName": "Tailwind CSS & PostCSS",
      "matchPackageNames": ["tailwindcss", "@tailwindcss/postcss", "postcss", "autoprefixer", "tailwind-merge"]
    },
    {
      "groupName": "Vercel AI SDK & Providers",
      "matchPackageNames": ["ai", "@ai-sdk/openai", "@ai-sdk/anthropic", "@ai-sdk/react"]
    },
    {
      "groupName": "LangChain Ecosystem",
      "matchPackageNames": ["langchain", "@langchain/core", "@langchain/openai", "@langchain/anthropic", "@langchain/community"]
    },
    {
      "groupName": "Langfuse Observability",
      "matchPackageNames": ["langfuse", "langfuse-vercel"]
    },
    {
      "groupName": "Clerk Authentication",
      "matchPackageNames": ["@clerk/nextjs", "@clerk/backend"]
    },
    {
      "groupName": "Prisma ORM",
      "matchPackageNames": ["prisma", "@prisma/client"]
    },
    {
      "groupName": "Hono Framework",
      "matchPackageNames": ["hono", "@hono/zod-validator"]
    },
    {
      "groupName": "Radix UI Primitives",
      "matchPackageNames": ["/^@radix-ui\\//"]
    },
    {
      "groupName": "Jest Testing Stack",
      "matchPackageNames": ["jest", "jest-environment-node", "@types/jest", "ts-jest"]
    },
    {
      "groupName": "TypeScript ESLint",
      "matchPackageNames": ["@typescript-eslint/eslint-plugin", "@typescript-eslint/parser", "eslint", "eslint-config-prettier", "eslint-plugin-react-hooks"]
    },
    {
      "description": "Hold TypeScript 7.x and @types/node 26.x until Node LTS and compiler ecosystem stabilize",
      "matchPackageNames": ["typescript", "@types/node"],
      "matchUpdateTypes": ["major"],
      "enabled": false
    }
  ]
}
```

---

## 3. GitHub Actions Audit (8 Workflows)

A read-only Renovate dry-run lookup (`--enabled-managers=github-actions`) succeeded via the authenticated `gh` CLI (note: `GITHUB_COM_TOKEN` and `GITHUB_TOKEN` were unset in the shell; token was passed via env substitution only and never logged).

- **Workflows scanned:** 8 (`.github/workflows/*.yml`)
- **Dependencies extracted:** 51
- **Updates available:** **32** (all `major`, across 7 files, 0 dependency warnings)

### Available Major Updates (10 Unique Tracks)

| Action / Runtime | Current → Latest | Affected Workflow(s) |
| :--- | :--- | :--- |
| `actions/cache` | `v4` → `v6` | `ai-evals.yml`, `ci.yml` |
| `actions/checkout` | `v4` → `v7` | `ai-evals.yml`, `ci.yml`, `claude-code-review.yml`, `claude.yml`, `codex-code-review.yml`, `vitest-stack.yml` |
| `actions/checkout` | `v5` → `v7` | `codex-pr-review.yml` |
| `actions/download-artifact` | `v4` → `v8` | `ai-evals.yml` |
| `actions/github-script` | `v7` → `v9` | `ai-evals.yml`, `claude-code-review.yml`, `claude.yml`, `codex-code-review.yml`, `codex-pr-review.yml`, `vitest-stack.yml` |
| `actions/setup-node` | `v4` → `v7` | `ai-evals.yml`, `ci.yml` |
| `actions/upload-artifact` | `v4` → `v7` | `ai-evals.yml`, `vitest-stack.yml` |
| `dorny/paths-filter` | `v3` → `v4` | `ai-evals.yml` |
| `node` | `22` → `26` | `ci.yml` (2 occurrences) |
| `pnpm/action-setup` | `v4` → `v6` | `ai-evals.yml`, `ci.yml` |

### Up to Date (4 Occurrences)
- `anthropics/claude-code-action@v1` (`claude-code-review.yml`, `claude.yml`, `codex-code-review.yml`)
- `openai/codex-action@v1` (`codex-pr-review.yml`)

### Skipped (15 Occurrences)
- `ubuntu-latest` (`invalid-version`, 12 occurrences across 7 files)
- `pnpm` at `${{ env.PNPM_VERSION }}` (`invalid-value`, `ai-evals.yml`)
- `node` at `${{ env.NODE_VERSION }}` (`invalid-value`, `ai-evals.yml`)
- `drgaciw/agents-skills-repo` (`unversioned-reference`, `docs-guidance-validation.yml`)

> **Local Lookup Note:** Running Renovate locally without `gh` auth or `GITHUB_COM_TOKEN` skips remote tag lookups with `github-token-required`. Non-fatal local warnings observed during the run: `RE2 not usable, falling back to RegExp` and `Unknown error fetching default owner preset` (×2, expected on `--platform=local`).

---

## 4. Remaining Upgrade Roadmap (Post-Alignment)

Always use `pnpm` (never `npm` or `yarn`). Verify every batch against the **Jev (`typesafe/jev`) Definition of Done Gate** in Section 5.

### Stage A: Safe Minor Updates (150 candidates remaining)

Backward-compatible minor bumps grouped to match `renovate.json`:

| Group | Key Current → Target Minors | Notes |
| :--- | :--- | :--- |
| **Next.js & React** | `next` / `eslint-config-next`: `16.2.6` → `16.5.3`<br>`react` / `react-dom`: `19.2.6` → `19.3.1`<br>`@types/react`: `^19.2.0` → `19.3.4`<br>`@types/react-dom`: `^19.2.0` → `19.3.0` | Grouped by `renovate.json`; verify App Router builds across all 3 apps. |
| **Clerk & Auth** | `@clerk/nextjs`: `^7.4.1` → `7.15.3`<br>`@clerk/backend`: `^3.4.13` → `3.41.0`<br>`@clerk/shared`: `^4.15.0` → `4.55.0` | Review `@clerk/shared` pin before bumping. |
| **Prisma & Postgres** | `prisma` / `@prisma/client` / `@prisma/adapter-pg`: `^7.8.0` → `7.10.1`<br>`pg` / `@types/pg`: `^8.16.3`/`^8.15.5` → `8.23.1` | Run `pnpm run db:generate` and check `pgvector` compatibility. |
| **Hono & Zod** | `hono`: `^4.7.11` → `4.13.27`<br>`@hono/zod-validator`: `^0.8.0` → `0.9.1`<br>`zod`: `^4.4.3` → `4.6.7` | Run service tests across all 7 `services/*`. |
| **UI & Data Fetching** | `@tanstack/react-query`: `^5.90.12` → `5.108.9`<br>`@radix-ui/react-{dialog,popover,select,slot}`: `^1.1.x–^2.2.x` → `1.3.6–2.5.1`<br>`react-hook-form`: `^7.66.0` → `7.94.0`<br>`react-big-calendar`: `^1.19.4` → `1.20.0`<br>`lucide-react`: `^0.294.0` → `0.577.0`<br>`moment`: `^2.30.1` → `2.31.0` | `lucide-react` 0.294 → 0.577 is a large pre-1.0 jump; verify icon imports. |
| **Observability & AI (In-Range)** | `langfuse` / `langfuse-vercel`: `^3.26.0`/`^3.38.6` → `3.39.2`<br>`@vercel/otel`: `^2.1.0` → `2.3.0`<br>`@opentelemetry/{api-logs,instrumentation,sdk-logs}`: `^0.208.0` → `0.223.x` / `0.303.0`<br>`@anthropic-ai/sdk`: `^0.30.0` → `0.137.0`<br>`compromise`: `^14.14.0` → `14.21.0` | Hold `@opentelemetry/instrumentation@0.303.0` if peer constraint conflicts with `@opentelemetry/sdk-logs@0.223.x`. |
| **Integrations & Infra** | `ioredis`: `^5.8.2` → `5.11.1`<br>`pusher-js`: `^8.4.0-rc2` → `8.6.0` (stable)<br>`axios`: `^1.6.7` → `1.22.0`<br>`@microsoft/microsoft-graph-client`: `^3.0.7` → `3.1.0`<br>`@vercel/blob`: `^0.22.0` → `0.27.3`<br>`pdfkit` / `@types/pdfkit`: `^0.14.0`/`^0.13.0` → `0.21.0`/`0.17.7` | Replaces `pusher-js` RC pin with stable `8.6.0`. |
| **Tooling & Test Runners** | `turbo`: `^2.7.1` → `2.11.17`<br>`prettier`: `^3.7.4` → `3.10.3`<br>`tsx`: `^4.19.1` → `4.23.16`<br>`jest` / `jest-environment-{node,jsdom}`: `^30.4.1` → `30.5.2`<br>`typescript-eslint`: `^8.59.3` → `8.76.0`<br>`eslint-config-prettier`: `^10.1.8` → `10.2.0`<br>`@playwright/test`: `^1.55.1` → `1.66.1`<br>`@types/node`: `^22.8.6` → `22.20.8`<br>`pnpm`: `10.11.0` → `10.34.10` | Align `tailwindcss` / `@tailwindcss/postcss` in standalone `workflows/` separately if desired. |

### Stage B: Remaining Major Upgrades (115 candidates across 38 packages)

Execute in dedicated PRs per package group:

| Package Group | Current → Target | Affected Workspaces | Key Migration Notes |
| :--- | :--- | :--- | :--- |
| **Vercel AI SDK 7 & Providers 4** | `ai`: `^6.0.351` → `7.1.15`<br>`@ai-sdk/openai`: `^3.0.150` → `4.0.141`<br>`@ai-sdk/anthropic`: `^3.0.148` → `4.0.125`<br>`@ai-sdk/react`: `^3.0.354` → `4.0.211`<br>`openai`: `^4.67.0` → `7.79.0`<br>`@anthropic-ai/sdk`: `^0.30.0` → `1.23.0` | `apps/main`, `apps/student`, `packages/ai`, `packages/ai-evals` | Verify `services/ai` buffered student eligibility guard (`eligibilityResponseGuard`) and `streamText`/`generateText` result shapes. Remember to update root `pnpm.overrides.ai`. |
| **Hono 5** | `hono`: `^4.7.11` → `5.0.3` | All 7 `services/*`, `packages/api-utils`, `packages/auth` | Upgrade together with `@hono/zod-validator` compatibility check. |
| **Integration SDKs** | `resend`: `^3.2.0` → `6.50.0`<br>`@vercel/blob`: `^0.22.0` → `3.0.0`<br>`googleapis`: `^133.0.0` → `191.0.0`<br>`canvas-api`: `^1.0.0` → `3.6.0`<br>`ioredis`: `^5.8.2` → `6.2.0`<br>`@vercel/analytics`: `^1.3.1` → `2.0.1` | `services/integration`, `packages/ai`, `packages/ai-evals` | Verify email response error shapes in `services/integration` and blob upload return metadata. |
| **UI Component Libraries** | `recharts`: `^2.15.4` → `3.11.3`<br>`zustand`: `^4.5.7` → `5.1.0`<br>`@tanstack/react-table`: `^8.21.3` → `9.3.1`<br>`date-fns`: `^3.6.0` → `4.4.0`<br>`lucide-react`: `^0.294.0` → `1.94.0`<br>`sonner`: `^1.7.4` → `2.0.8`<br>`react-diff-viewer-continued`: `^3.4.0` → `4.4.0`<br>`@hookform/resolvers`: `^5.2.2` → `7.0.22` | `apps/main`, `apps/student`, `apps/admin`, `packages/ui`, `services/compliance` | Verify compliance diff modal (`ReactDiffViewer`), admin tables, and charts. |
| **ESLint 10 & Plugins** | `eslint`: `^9.39.5` → `10.17.0`<br>`@eslint/js`: `^9.39.5` → `10.0.1`<br>`eslint-plugin-react-hooks`: `^5.2.0` → `7.1.1` | `apps/*`, `packages/config`, `services/advising`, `workflows` | Confirm flat config (`eslint.config.mjs`) compatibility across `eslint-config-next` and `typescript-eslint`. |
| **Test Runners, Build & CLI** | `vitest`: `^4.1.12` → `5.1.2`<br>`@testing-library/jest-dom`: `^6.9.1` → `8.0.0`<br>`tsup`: `^8.3.5` → `9.0.0`<br>`lint-staged`: `^16.2.7` → `17.7.0`<br>`chalk`: `^5.3.0` → `6.0.1`<br>`commander`: `^12.1.0` → `15.1.0`<br>`inquirer`: `^13.1.0` → `16.0.1`<br>`ora`: `^8.1.0` → `10.0.0`<br>`dotenv`: `^16.6.1` → `18.0.10`<br>`write-file-atomic`: `^5.0.1` → `8.0.0`<br>`@opentelemetry/sdk-logs`: `^0.208.0` → `3.2.0` | `packages/ai`, `packages/ai-evals`, `packages/auth`, all 7 `services/*`, root | Check `.github/workflows/vitest-stack.yml` and `packages/ai-evals/cli.ts` bundle output. |
| **GitHub Actions** | See Section 3 (`actions/checkout` `v7`, `actions/cache` `v6`, `actions/setup-node` `v7`, `pnpm/action-setup` `v6`, `node` `26`, etc.) | `.github/workflows/*.yml` | Test in a dedicated CI PR; keep `node` in `ci.yml` aligned with Vercel/local LTS. |
| **Held / Deferred by Policy** | `typescript`: `^5.9.3` → `7.1.2` *(19)*<br>`@types/node`: `^22.8.6` → `26.6.12` *(17)*<br>`pnpm`: `10.11.0` → `12.30.1` *(1)* | Entire monorepo | **`typescript` 7.x and `@types/node` 26.x are explicitly held (`"enabled": false`) in `renovate.json`** until Node LTS and the compiler ecosystem stabilize. Hold `pnpm` 12.x until CI and Corepack policies are updated. |

---

## 5. Jev (`typesafe/jev`) Definition of Done Rubric for Dependency Updates

Every Renovate update batch can be gated automatically using the **`typesafe/jev`** structured decision model on Cloudflare Workers AI:

```json
{
  "state": {
    "phase": "Stage A - Safe Minor Updates",
    "grouped_packages": ["hono@4.13.27", "@tanstack/react-query@5.108.9", "turbo@2.11.17"],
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

### Passing Gate Thresholds
- `lockfile_and_build_clean` (`noul`, **hardGate**): $P(\text{yes}) \ge 0.95$
- `no_workspace_split_introduced` (`noul`, **hardGate**): $P(\text{yes}) \ge 0.90$
- `critical_compliance_and_ai_guards_intact` (`noul`, **hardGate**): $P(\text{yes}) \ge 0.95$
- `merge_action` (`choice`, **hardGate**): Must be `"auto_merge"` or `"manual_review_required"` (`confidence` $\ge 0.80$); `"block_and_rollback"` fails the gate immediately.
- `upgrade_safety_score` (`score`): Normalized score $\ge 0.75$.

---

## 6. How to Re-Run Renovate Locally Anytime

```bash
export PATH="/home/username01/.local/share/mise/installs/node/lts/bin:$PATH"

# Full npm/pnpm + GitHub Actions lookup (pass gh token without logging it)
LOG_LEVEL=warn GITHUB_COM_TOKEN="$(gh auth token)" \
  renovate --platform=local --dry-run=lookup \
  --report-type=file --report-path=renovate-report.json

# GitHub Actions only
LOG_LEVEL=warn GITHUB_COM_TOKEN="$(gh auth token)" \
  renovate --platform=local --dry-run=lookup \
  --enabled-managers=github-actions \
  --report-type=file --report-path=gh-actions-report.json
```

### Standard Post-Update Verification Commands

```bash
pnpm install
pnpm run db:generate
pnpm run type-check
pnpm run test
pnpm run build
```

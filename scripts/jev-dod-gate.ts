#!/usr/bin/env tsx

/**
 * Jev (`typesafe/jev`) Definition of Done Gate CLI
 *
 * Evaluates repository or artifact state against the 6 project DoD rubrics
 * via `JevScorer` (Cloudflare Workers AI) or outputs pure wire payloads with
 * `--dry-run`. Zero external CLI dependencies.
 */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  ALL_JEV_DOD_RUBRICS,
  JevScorer,
  buildJevPayload,
  getJevDoDRubricById,
} from '../packages/ai-evals/src/scorers/jev-scorer';

interface CliOptions {
  help: boolean;
  list: boolean;
  dryRun: boolean;
  rubricId: string;
  stateFile?: string;
}

const DEFAULT_RUBRIC_ID = 'env-config-dod';
const LEAKED_CLERK_KEY_PATTERN = /pk_test_ZG9t|sk_test_podJ/;
const SERVICE_NAMES = [
  'advising',
  'ai',
  'compliance',
  'integration',
  'monitoring',
  'support',
  'user',
] as const;
const APP_NAMES = ['admin', 'main', 'student'] as const;

function printUsage(): void {
  console.log(`Usage: tsx scripts/jev-dod-gate.ts [options]

Options:
  --list                 List all available Jev DoD rubrics
  --rubric <id>          Rubric ID to evaluate (default: ${DEFAULT_RUBRIC_ID})
  --state-file <path>    Path to JSON or plain-text state file
  --dry-run              Print the pure Jev wire payload without calling Cloudflare Workers AI
  -h, --help             Show this help message

Environment Variables (required unless --dry-run is set):
  CLOUDFLARE_ACCOUNT_ID     Cloudflare account ID
  CLOUDFLARE_API_TOKEN      Cloudflare Workers AI API token
  CLOUDFLARE_AI_GATEWAY_URL Optional Cloudflare AI Gateway base URL
  JEV_MODEL_ID              Optional model override (default: typesafe/jev)

Examples:
  tsx scripts/jev-dod-gate.ts --list
  tsx scripts/jev-dod-gate.ts --rubric env-config-dod --dry-run
  tsx scripts/jev-dod-gate.ts --rubric engineering-pr-dod --state-file ./pr-state.json --dry-run
`);
}

function parseCliArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    help: false,
    list: false,
    dryRun: false,
    rubricId: DEFAULT_RUBRIC_ID,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }

    if (arg === '--list') {
      options.list = true;
      continue;
    }

    if (arg === '--dry-run') {
      options.dryRun = true;
      continue;
    }

    if (arg === '--rubric') {
      const value = argv[i + 1];
      if (!value || value.startsWith('-')) {
        throw new Error('Missing value for --rubric');
      }
      options.rubricId = value;
      i += 1;
      continue;
    }

    if (arg.startsWith('--rubric=')) {
      const value = arg.slice('--rubric='.length);
      if (!value) {
        throw new Error('Missing value for --rubric');
      }
      options.rubricId = value;
      continue;
    }

    if (arg === '--state-file') {
      const value = argv[i + 1];
      if (!value || value.startsWith('-')) {
        throw new Error('Missing value for --state-file');
      }
      options.stateFile = value;
      i += 1;
      continue;
    }

    if (arg.startsWith('--state-file=')) {
      const value = arg.slice('--state-file='.length);
      if (!value) {
        throw new Error('Missing value for --state-file');
      }
      options.stateFile = value;
      continue;
    }

    throw new Error(`Unknown argument: ${arg}`);
  }

  return options;
}

function getRepoRoot(): string {
  if (typeof __dirname === 'string') {
    return resolve(__dirname, '..');
  }
  if (process.argv[1]) {
    return resolve(dirname(resolve(process.argv[1])), '..');
  }
  return process.cwd();
}

function hasEnvVarAssignment(content: string, key: string): boolean {
  const pattern = new RegExp(`^\\s*${key}\\s*=`, 'm');
  return pattern.test(content);
}

/**
 * Collects strictly boolean/structural environment configuration metadata.
 * Never reads live `.env` secret values and never exposes matched key strings.
 */
function collectEnvConfigState(repoRoot: string): Record<string, unknown> {
  const rootEnvExamplePath = resolve(repoRoot, '.env.example');
  const rootEnvPath = resolve(repoRoot, '.env');
  const rootEnvLocalBackupPath = resolve(repoRoot, '.env.local.backup');
  const centralEnvSchemaPath = resolve(repoRoot, 'packages/config/env/index.ts');

  const rootEnvExampleExists = existsSync(rootEnvExamplePath);
  const rootEnvExists = existsSync(rootEnvPath);

  const envExampleContent = rootEnvExampleExists
    ? readFileSync(rootEnvExamplePath, 'utf8')
    : '';
  const envLocalBackupContent = existsSync(rootEnvLocalBackupPath)
    ? readFileSync(rootEnvLocalBackupPath, 'utf8')
    : '';

  const leakedClerkTestKeysDetected =
    LEAKED_CLERK_KEY_PATTERN.test(envExampleContent) ||
    LEAKED_CLERK_KEY_PATTERN.test(envLocalBackupContent);

  const cloudflareJevVarsDocumentedInExample =
    hasEnvVarAssignment(envExampleContent, 'CLOUDFLARE_ACCOUNT_ID') &&
    hasEnvVarAssignment(envExampleContent, 'CLOUDFLARE_API_TOKEN') &&
    hasEnvVarAssignment(envExampleContent, 'JEV_MODEL_ID');

  const cronSecretsDocumentedInExample =
    hasEnvVarAssignment(envExampleContent, 'CRON_SECRET') &&
    hasEnvVarAssignment(envExampleContent, 'REGULATION_CRON_SECRET');

  const serviceEnvExamples: Record<string, boolean> = {};
  for (const service of SERVICE_NAMES) {
    serviceEnvExamples[service] = existsSync(
      resolve(repoRoot, 'services', service, '.env.example')
    );
  }

  const appEnvExamples: Record<string, boolean> = {};
  for (const app of APP_NAMES) {
    appEnvExamples[app] = existsSync(
      resolve(repoRoot, 'apps', app, '.env.example')
    );
  }

  return {
    root_env_example_exists: rootEnvExampleExists,
    root_env_exists: rootEnvExists,
    leaked_clerk_test_keys_detected: leakedClerkTestKeysDetected,
    cloudflare_jev_vars_documented_in_example: cloudflareJevVarsDocumentedInExample,
    cron_secrets_documented_in_example: cronSecretsDocumentedInExample,
    central_env_schema_exists: existsSync(centralEnvSchemaPath),
    service_env_examples: serviceEnvExamples,
    app_env_examples: appEnvExamples,
  };
}

function readStateFile(stateFilePath: string): unknown {
  const resolvedPath = resolve(process.cwd(), stateFilePath);
  if (!existsSync(resolvedPath)) {
    throw new Error(`State file not found: ${resolvedPath}`);
  }

  const raw = readFileSync(resolvedPath, 'utf8');
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

async function main(): Promise<void> {
  let options: CliOptions;
  try {
    options = parseCliArgs(process.argv.slice(2));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Error: ${message}`);
    console.error('Run with --help for usage information.');
    process.exit(1);
    return;
  }

  if (options.help) {
    printUsage();
    process.exit(0);
    return;
  }

  if (options.list) {
    for (const rubric of ALL_JEV_DOD_RUBRICS) {
      console.log(`${rubric.id}`);
      console.log(`  Name:          ${rubric.name}`);
      console.log(`  Passing Score: ${rubric.passingScore}`);
      console.log(`  Description:   ${rubric.description}`);
      console.log('');
    }
    process.exit(0);
    return;
  }

  const rubric = getJevDoDRubricById(options.rubricId);
  if (!rubric) {
    const available = ALL_JEV_DOD_RUBRICS.map(
      (item: { id: string }) => item.id
    ).join(', ');
    console.error(
      `Error: Unknown rubric "${options.rubricId}". Available rubrics: ${available}`
    );
    process.exit(1);
    return;
  }

  let state: unknown;
  if (options.stateFile) {
    try {
      state = readStateFile(options.stateFile);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`Error: ${message}`);
      process.exit(1);
      return;
    }
  } else if (rubric.id === 'env-config-dod') {
    state = collectEnvConfigState(getRepoRoot());
  } else {
    console.error(
      `Error: Rubric "${rubric.id}" requires --state-file <path> (pass --state-file <path>, optionally with --dry-run).`
    );
    process.exit(1);
    return;
  }

  if (options.dryRun) {
    const payload = buildJevPayload(rubric, state);
    console.log(JSON.stringify(payload, null, 2));
    process.exit(0);
    return;
  }

  const scorer = new JevScorer({ rubric });
  const result = await scorer.score(state, undefined);
  const metadata = result.metadata ?? {};

  const summary = {
    rubricId: rubric.id,
    passed: result.passed,
    score: result.score,
    decisionAction:
      typeof metadata.decisionAction === 'string'
        ? metadata.decisionAction
        : result.passed
          ? 'PROCEED'
          : 'BLOCK',
    hardGateFailures: Array.isArray(metadata.hardGateFailures)
      ? metadata.hardGateFailures
      : [],
    breakdown: result.breakdown ?? {},
    reason: result.reason ?? '',
  };

  console.log(JSON.stringify(summary, null, 2));
  process.exit(result.passed ? 0 : 1);
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Fatal error: ${message}`);
  process.exit(1);
});

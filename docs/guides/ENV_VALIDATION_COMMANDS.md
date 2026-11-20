# Environment Validation - Quick Command Reference

## Installation

```bash
# Install dependencies (already done)
pnpm install

# Verify config package
pnpm list zod
# Should show zod@3.23.8 in packages/config
```

## Local Multi-Zone & Monorepo Setup

### Next.js App `.env.local` Symlinks

Next.js loads `.env*` files from each app's directory (`apps/main`, `apps/student`, `apps/admin`) rather than the monorepo root `.env`. Both `.env` and `.env*.local` are gitignored in `.gitignore`, so you can maintain a single root `.env` by symlinking each app's `.env.local` to it:

```bash
ln -sf ../../.env apps/main/.env.local
ln -sf ../../.env apps/student/.env.local
ln -sf ../../.env apps/admin/.env.local
```

### Non-Colliding Local Multi-Zone & Microservice Ports

When running the Next.js multi-zone apps alongside backend Hono microservices locally, `packages/config/env/index.ts` and `.env.example` assign `PORT` defaults (`3001`–`3003`) that collide with `apps/student` (`:3001`), `apps/admin` (`:3002`), and optional `DOCS_APP_URL` (`:3003`). Set explicit non-colliding `4001`–`4007` ports for the backend Hono services:

| Workspace | Env Variable(s) | Config / App Default | Non-Colliding Local Port |
|-----------|-----------------|----------------------|--------------------------|
| `apps/main` (`@aah/main`) | `PORT`, `NEXT_PUBLIC_APP_URL` | `:3000` | `:3000` |
| `apps/student` (`@aah/student`) | `STUDENT_PORTAL_URL` | `:3001` | `:3001` |
| `apps/admin` (`@aah/admin`) | `ADMIN_PORTAL_URL` | `:3002` | `:3002` |
| Docs zone (optional, no `apps/docs` workspace) | `DOCS_APP_URL` | `:3003` (omit if not running docs) | `:3003` (optional) |
| `services/user` (`@aah/service-user`) | `PORT`, `USER_SERVICE_URL` | `:3001` | `:4001` |
| `services/advising` (`@aah/service-advising`) | `PORT`, `ADVISING_SERVICE_URL` | `:3002` | `:4002` |
| `services/compliance` (`@aah/service-compliance`) | `PORT`, `COMPLIANCE_SERVICE_URL` | `:3003` | `:4003` |
| `services/monitoring` (`@aah/service-monitoring`) | `PORT`, `MONITORING_SERVICE_URL` | `:3004` | `:4004` |
| `services/support` (`@aah/service-support`) | `PORT`, `SUPPORT_SERVICE_URL` | `:3005` | `:4005` |
| `services/integration` (`@aah/service-integration`) | `PORT`, `INTEGRATION_SERVICE_URL` | `:3006` | `:4006` |
| `services/ai` (`@aah/service-ai`) | `PORT`, `AI_SERVICE_URL` | `:3007` | `:4007` |

Notes:
- Configure `USER_SERVICE_URL` through `AI_SERVICE_URL` in root `.env` (`http://localhost:4001` through `http://localhost:4007`), and set `STUDENT_PORTAL_URL=http://localhost:3001` and `ADMIN_PORTAL_URL=http://localhost:3002` (`DOCS_APP_URL` is only needed when running a docs app).
- `apps/main/lib/services/serviceClient.ts` (`getDefaultPort`) swaps `compliance` (`3002`) and `advising` (`3003`) relative to `packages/config/env/index.ts` and `.env.example` (and also includes a `coach: 3008` fallback), so always set explicit `*_SERVICE_URL` variables in `.env`.
- Because root `.env` sets `PORT=3000` for `apps/main` and services read `PORT` (`user`, `advising`, `compliance`, `support`, and `ai` also fall back to `../../.env`), pass `PORT` per service (or in `services/<service>/.env`) when launching services locally:

```bash
PORT=4001 pnpm --filter @aah/service-user dev
PORT=4002 pnpm --filter @aah/service-advising dev
PORT=4003 pnpm --filter @aah/service-compliance dev
PORT=4004 pnpm --filter @aah/service-monitoring dev
PORT=4005 pnpm --filter @aah/service-support dev
PORT=4006 pnpm --filter @aah/service-integration dev
PORT=4007 pnpm --filter @aah/service-ai dev
```

### Corepack Non-Interactive `pnpm` Usage

Root `package.json` pins `"packageManager": "pnpm@10.11.0"`. In automated, CI, or agent shells, Corepack can pause on an interactive download confirmation prompt if that version is not already cached. Prefix `pnpm` commands with `COREPACK_ENABLE_DOWNLOAD_PROMPT=0` (or export it in your shell):

```bash
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm install
COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm --filter @aah/config type-check
```

## Development

### Test Environment Validation

```bash
# Test AI service (example with validation)
pnpm --filter @aah/service-ai dev

# Test with invalid env (should fail fast)
DATABASE_URL=invalid pnpm --filter @aah/service-ai dev

# Test with missing required var (should fail fast)
unset OPENAI_API_KEY && pnpm --filter @aah/service-ai dev
```

### Type Checking

```bash
# Check all packages
turbo run type-check

# Check specific service
pnpm --filter @aah/service-ai type-check

# Check config package
pnpm --filter @aah/config type-check
```

## Migration Commands

### Migrate a Backend Service

```bash
# 1. Create env.ts
cat > services/{service}/src/config/env.ts << 'EOF'
import { {service}ServiceEnvSchema, validateEnv, type {Service}ServiceEnv } from '@aah/config/env'

export const env: {Service}ServiceEnv = validateEnv({service}ServiceEnvSchema)
export { isProduction, isDevelopment, isTest } from '@aah/config/env'
EOF

# 2. Test the service
pnpm --filter @aah/service-{service} dev

# 3. Check for TypeScript errors
pnpm --filter @aah/service-{service} type-check
```

### Migrate a Frontend App

```bash
# 1. Install @t3-oss/env-nextjs
pnpm --filter @aah/app-{app} add @t3-oss/env-nextjs

# 2. Create env.mjs (see ENV_VALIDATION_SUMMARY.md for template)

# 3. Test the app
pnpm --filter @aah/app-{app} dev
```

## Debugging

### View Environment Schema

```bash
# Open the schema file
cat packages/config/env/index.ts | grep -A 20 "aiServiceEnvSchema"
```

### Test Validation Manually

```bash
# Create test script
cat > test-env.ts << 'EOF'
import { validateEnv, aiServiceEnvSchema } from '@aah/config/env'

try {
  const env = validateEnv(aiServiceEnvSchema, {
    DATABASE_URL: 'postgresql://localhost:5432/db',
    OPENAI_API_KEY: 'sk-test',
    ANTHROPIC_API_KEY: 'sk-ant-test',
    CLERK_SECRET_KEY: 'test',
    JWT_SECRET: '12345678901234567890123456789012',
    ENCRYPTION_KEY: '12345678901234567890123456789012',
  })
  console.log('✅ Validation passed')
  console.log('Port:', env.PORT)
} catch (error) {
  console.error('❌ Validation failed:', error)
}
EOF

# Run test
npx tsx test-env.ts

# Cleanup
rm test-env.ts
```

### Check What Env Vars a Service Needs

```bash
# View service schema
cat packages/config/env/index.ts | grep -A 30 "aiServiceEnvSchema"

# Or use TypeScript to explore
npx tsx -e "
import { aiServiceEnvSchema } from '@aah/config/env'
console.log(aiServiceEnvSchema.shape)
"
```

## Troubleshooting

### "Cannot find module '@aah/config/env'"

```bash
# Rebuild config package
turbo run build --filter=@aah/config --force
pnpm install
```

### "Environment validation failed"

```bash
# Check which vars are invalid
pnpm --filter @aah/service-ai dev 2>&1 | grep -A 20 "Invalid environment"

# Copy .env.example if missing
cp .env.example .env

# Or copy service-specific example
cp services/ai/.env.example services/ai/.env
```

### TypeScript Errors

```bash
# Clear cache and rebuild
rm -rf node_modules/.cache
turbo run type-check --force

# Or rebuild everything
rm -rf node_modules pnpm-lock.yaml .turbo
pnpm install
turbo run build
```

## Verification

### Check Migration Status

```bash
# Check if service has env.ts
ls -la services/*/src/config/env.ts

# Check if service uses validated env
grep -r "from './env'" services/*/src/config/index.ts
```

### Test All Services

```bash
# Start all services (will validate env for each)
turbo run dev

# Or test individually
for service in user advising compliance monitoring support integration ai; do
  echo "Testing $service..."
  pnpm --filter @aah/service-$service dev &
  sleep 2
  kill %1
done
```

## Useful Aliases

Add to your `~/.bashrc` or `~/.zshrc`:

```bash
# Environment validation shortcuts
alias env-check='turbo run type-check'
alias env-test='pnpm --filter @aah/service-ai dev'
alias env-schema='cat packages/config/env/index.ts'

# Service testing
alias test-ai='pnpm --filter @aah/service-ai dev'
alias test-user='pnpm --filter @aah/service-user dev'
alias test-all='turbo run dev'
```

## Quick Reference

| Command | Purpose |
|---------|---------|
| `pnpm install` | Install dependencies |
| `turbo run type-check` | Check all TypeScript |
| `pnpm --filter @aah/service-ai dev` | Test AI service |
| `cat packages/config/env/index.ts` | View schemas |
| `npx tsx test-env.ts` | Test validation manually |

## Documentation

- **Full Guide**: `.kiro/specs/microservices-architecture/ENV_VALIDATION_ROLLOUT.md`
- **Summary**: `ENVIRONMENT_VALIDATION_SUMMARY.md`
- **Task Doc**: `.kiro/specs/microservices-architecture/TASK_1.1_ENV_VALIDATION.md`
- **Schemas**: `packages/config/env/index.ts`

---

**Quick Start**: Run `pnpm install` then `pnpm --filter @aah/service-ai dev` to see validation in action!

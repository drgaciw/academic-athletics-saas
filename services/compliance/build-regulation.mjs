import { build } from 'tsup'
import { mkdir, writeFile } from 'node:fs/promises'

// Bundle the workspace TypeScript and generated Prisma client before Vercel
// traces the function. Keep the normal Hono service build unchanged.
await build({
  entry: { regulation: 'src/regulation-handler.ts' },
  outDir: 'dist',
  format: ['esm'],
  outExtension: () => ({ js: '.mjs' }),
  platform: 'node',
  target: 'node22',
  splitting: false,
  noExternal: ['@aah/database'],
  banner: { js: "import { createRequire as makeRequire } from 'node:module'; const require = makeRequire(import.meta.url);" },
})
await mkdir('public', { recursive: true })
await writeFile('public/robots.txt', 'User-agent: *\nDisallow: /\n')

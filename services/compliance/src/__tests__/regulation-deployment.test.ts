import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import vercelConfig from '../../vercel.json'

const serviceRoot = resolve(__dirname, '../..')

describe('regulation worker deployment config', () => {
  // Vercel looks for functions before the build runs, so generated files don't count.
  it.each(Object.keys(vercelConfig.functions))('has %s committed to git', (file) => {
    const tracked = execFileSync('git', ['ls-files', file], { cwd: serviceRoot, encoding: 'utf8' })
    expect(tracked.trim()).toBe(file)
  })

  it('turns off the Hono preset, which looks for a server instead of a function', () => {
    expect(vercelConfig.framework).toBeNull()
  })
})

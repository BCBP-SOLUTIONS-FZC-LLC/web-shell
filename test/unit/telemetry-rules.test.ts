// @vitest-environment node
// Every log, metric and trace leaves through the platform SDK (docs/observability.md § Everything goes through the SDK):
// eslint.config.js forbids the console, the OpenTelemetry API and other telemetry libraries, and a hand-made beacon, in
// src/. Each case lints a snippet as if it lived in the shell, so the rules are proven to fire; the real files pass `npm run lint`.
import { join } from 'node:path'
import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'

const root = join(import.meta.dirname, '..', '..')
const eslint = new ESLint({ cwd: root })

/** The telemetry-rule messages ESLint reports for `code` placed at `file`. */
async function violations(file: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: join(root, file) })
  return result!.messages.filter((m) => ['no-console', 'no-restricted-syntax'].includes(m.ruleId ?? '')).map((m) => (m.ruleId === 'no-console' ? 'no-console' : m.message))
}

describe('the console', () => {
  it.each(['log', 'info', 'warn', 'error', 'debug', 'trace'])('console.%s is refused anywhere in src/', async (method) => {
    for (const file of ['src/app/bootstrap/probe.ts', 'src/presentation/pages/probe.tsx', 'src/infrastructure/api/probe.ts', 'src/domain/rules/probe.ts']) {
      expect(await violations(file, `console.${method}('x')\nexport {}`), file).toEqual(['no-console'])
    }
  })

  it('is not refused in the Node tools (scripts/, .github/scripts/): they are not the page', async () => {
    expect(await violations('scripts/probe.mjs', `console.log('x')`)).toEqual([])
  })
})

describe('telemetry libraries', () => {
  it.each(['@opentelemetry/api', '@opentelemetry/sdk-metrics', '@opentelemetry/exporter-trace-otlp-http', 'prom-client', 'web-vitals', 'pino', 'winston', 'loglevel', '@sentry/browser', 'dd-trace', '@datadog/browser-rum'])(
    '%s is refused: the SDK wraps telemetry',
    async (name) => {
      expect(await violations('src/app/bootstrap/probe.ts', `import * as t from '${name}'\nexport { t }`)).toEqual([expect.stringContaining('telemetry goes through the platform SDK only')])
    },
  )

  it('refuses a dynamic import, and a re-export, of one', async () => {
    expect(await violations('src/app/bootstrap/probe.ts', `export const t = import('@opentelemetry/api')`)).toHaveLength(1)
    expect(await violations('src/app/bootstrap/probe.ts', `export * from 'prom-client'`)).toHaveLength(1)
  })

  it('does not refuse the SDK, nor a package that only starts with the same letters', async () => {
    expect(
      await violations(
        'src/app/bootstrap/probe.ts',
        `import { getLogger } from '@bcbp-solutions-fzc-llc/frontend-sdk/logging'
         import { getServiceMeter } from '@bcbp-solutions-fzc-llc/frontend-sdk/metrics'
         import { withSpan } from '@bcbp-solutions-fzc-llc/frontend-sdk/tracing'
         import x from 'pinot'
         export const t = [getLogger, getServiceMeter, withSpan, x]`,
      ),
    ).toEqual([])
  })
})

describe('a hand-made beacon', () => {
  it('navigator.sendBeacon is refused', async () => {
    expect(await violations('src/infrastructure/telemetry/probe.ts', `export const f = () => navigator.sendBeacon('/otel/v1/logs', 'x')`)).toEqual([expect.stringContaining('No hand-made telemetry beacon')])
  })
})

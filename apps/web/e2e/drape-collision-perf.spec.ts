import { type Page, expect, test } from '@playwright/test'

import { PATTERN_TEMPLATE_KEYS, patternTemplateFor } from '../src/lib/pattern/templates'

/**
 * Drape time with and without cloth-to-cloth collision, in Chromium: on
 * this machine, and at phone size (375×812) with the CPU throttled 4× over
 * CDP, as the cloth-collision PR measured it. The solver runs on the page
 * itself here (imported from the dev server), so the throttle surely
 * applies. A measurement, not a check: it runs only with DRAPE_PERF=1 and
 * prints a table.
 */

test.skip(process.env.DRAPE_PERF !== '1', 'A measurement: set DRAPE_PERF=1')

const GARMENTS = ['tee-crew-short', 'hoodie', 'coat', 'dress']
const MODES = ['off', 'full', 'light'] as const
const ROUNDS = Number(process.env.DRAPE_PERF_ROUNDS ?? 3)

function patternOf(templateId: string) {
  const key = [...PATTERN_TEMPLATE_KEYS].reverse().find((entry) => entry.startsWith(`${templateId}@`))!
  return patternTemplateFor({ templateId, templateVersion: Number(key.split('@')[1]) })!.pattern
}

/** Milliseconds for one drape on the page, best of `ROUNDS`. */
async function drapeMs({ page, pattern, mode }: { page: Page; pattern: unknown; mode: string }) {
  return page.evaluate(
    async ({ pattern, mode, rounds }) => {
      const { runDrapeJob } = await import('/src/lib/cloth/drape-job.ts')
      let best = Infinity
      let seconds = 0

      for (let round = 0; round < rounds; round += 1) {
        const started = performance.now()
        let done: { mesh?: { seconds: number } } = {}
        runDrapeJob({ type: 'drape', job: round, pattern, collision: mode }, (message: { type: string }) => {
          if (message.type === 'done') done = message as typeof done
        })
        best = Math.min(best, performance.now() - started)
        seconds = done.mesh?.seconds ?? 0
      }

      return { ms: best, seconds }
    },
    { pattern, mode, rounds: ROUNDS },
  )
}

for (const device of ['laptop', 'phone-4x'] as const) {
  test(`drape time, ${device}`, async ({ page }) => {
    test.setTimeout(1_800_000)

    if (device === 'phone-4x') {
      await page.setViewportSize({ width: 375, height: 812 })
    }

    await page.goto('/')
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: device === 'phone-4x' ? 4 : 1 })
    // Warm the module and the JIT once.
    await drapeMs({ page, pattern: patternOf('tee-crew-short'), mode: 'full' })
    const rows: string[] = []

    for (const garment of GARMENTS) {
      const pattern = patternOf(garment)
      const result: Record<string, { ms: number; seconds: number }> = {}

      // Interleaved, so a busy machine slows every mode alike.
      for (const mode of MODES) {
        result[mode] = await drapeMs({ page, pattern, mode })
      }

      const extra = (mode: string) => `${Math.round((result[mode]!.ms / result.off!.ms - 1) * 100)}%`
      rows.push(
        `| ${device} | ${garment} | ${Math.round(result.off!.ms)} | ${Math.round(result.full!.ms)} (${extra('full')}) | ${Math.round(result.light!.ms)} (${extra('light')}) | ${result.off!.seconds.toFixed(1)} / ${result.full!.seconds.toFixed(1)} / ${result.light!.seconds.toFixed(1)} |`,
      )
      expect(result.full!.ms).toBeGreaterThan(0)
    }

    const table = ['| device | garment | off ms | full ms | light ms | simulated s (off / full / light) |', '|---|---|---|---|---|---|', ...rows].join('\n')
    console.log(table)
    await test.info().attach(`drape-perf-${device}.md`, { body: table, contentType: 'text/markdown' })
  })
}

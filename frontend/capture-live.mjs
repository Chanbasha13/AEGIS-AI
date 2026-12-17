// Capture already displayed evidence. Never trigger, compare, verify or call a provider.
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const origin = 'http://127.0.0.1:8000'
const output = fileURLToPath(new URL('../.runtime/live-screenshots/', import.meta.url))
const incidentId = /^INC-[A-F0-9]{8}$/
const filled = value => typeof value === 'string' && value.trim().length > 0

class Refusal extends Error {}
function requireEvidence(condition, message = 'The visible evidence could not be verified.') {
  if (!condition) throw new Refusal(message)
}

async function read(path) {
  try {
    const response = await fetch(origin + '/api/' + path, {
      redirect: 'error', signal: AbortSignal.timeout(5000),
    })
    if (response.ok) return await response.json()
  } catch {
    // Never echo response bodies, configuration, network errors or credentials.
  }
  throw new Refusal('Cannot read the local AEGIS console on port 8000.')
}

function livePlan(plan, model, memory) {
  if (plan?.mode !== 'live' || plan.stale || plan.engine !== model || plan.memory !== memory || plan.notices?.length !== 0 ||
      plan.source !== (memory ? 'Hindsight' : 'Disabled')) return false
  const ids = plan.recommendations.map(r => r.id)
  const order = plan.model_order
  return ids.length > 0 && order?.length === ids.length && new Set(order).size === ids.length &&
    order.every(id => ids.includes(id)) && (memory || plan.evidence.length === 0)
}

function sameFact(a, b) {
  return a.source === 'Hindsight' && b.source === 'Hindsight' && a.id === b.id &&
    filled(a.fact_id) && a.fact_id === b.fact_id && filled(a.text) && a.text === b.text
}

async function eligible(selected) {
  const { settings, runtime, incidents } = await read('state')
  requireEvidence(runtime?.mode === 'Live cloud mode' && runtime.strict === true &&
    settings.cloud === true && settings.hindsight === true && settings.groq === true &&
    filled(settings.model) && settings.model !== 'Signal rules' &&
    ['groq_rank', 'hindsight_recall'].every(op => runtime.last[op]?.ok === true && runtime.usage[op + '_calls'] > 0),
    'Capture requires strict Live cloud mode with successful Groq inference and Hindsight recall.')
  const retained = new Set(incidents.filter(i => incidentId.test(i.id) &&
    i.verified === true && i.status === 'Verified' && i.retention === 'Retained').map(i => i.id))
  let candidate
  for (const row of incidents) {
    if (!incidentId.test(row.id) || (selected && row.id !== selected)) continue
    // The explorer combines lab and room citations. Require the same fact in both views.
    const links = row.evidence.filter(e => retained.has(e.id) && e.id !== row.id && e.source === 'Hindsight')
    if (!links.length) continue
    const room = await read('incidents/' + row.id)
    if (room.id !== row.id || !livePlan(room.analysis, settings.model, true)) continue
    for (const fact of room.analysis.evidence) {
      if (!links.some(e => sameFact(e, fact))) continue
      const pair = room.comparison
      const lab = pair?.mode === 'live' && pair.comparable === true && livePlan(pair.baseline, settings.model, false) &&
        livePlan(pair.enabled, settings.model, true) && pair.enabled.evidence.some(e => sameFact(e, fact))
      const record = { id: row.id, version: room.version, model: settings.model, fact, lab }
      if (lab) return record
      candidate ??= record
    }
  }
  requireEvidence(candidate, 'No live incident cites the same verified, retained Hindsight fact in both views.')
  return candidate
}

async function visible(locator, ...tokens) {
  await locator.waitFor({ state: 'visible' })
  const normalize = text => text.replace(/\s+/g, ' ').trim()
  const content = normalize(await locator.innerText())
  requireEvidence(tokens.every(token => content.includes(normalize(token))))
}

async function expand(details) {
  if (await details.getAttribute('open') === null) await details.locator('summary').click()
}

async function images({ id, model, fact, lab }) {
  const { chromium } = await import('@playwright/test')
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 960 }, reducedMotion: 'reduce', serviceWorkers: 'block',
    })
    // Only local reads are permitted, including the console's own polling.
    await context.route('**/*', route => {
      const request = route.request()
      const url = new URL(request.url())
      const readOnly = !url.pathname.startsWith('/api/') ||
        /^\/api\/(state|incidents\/INC-[A-F0-9]{8}(\/log)?)$/.test(url.pathname)
      return request.method() === 'GET' && url.origin === origin && readOnly
        ? route.continue() : route.abort()
    })
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    const shots = {}
    async function capture(name) {
      await visible(page.locator('.bar .mode-badge.connected'), 'Live cloud mode')
      requireEvidence(!await page.locator('.toast, .working').count())
      const text = await page.locator('body').innerText()
      requireEvidence(!/\b(?:gsk_|hs_|hsk_|sk-|github_pat_|ghp_)[\w-]{16,}|\bBearer\s+\S+/i.test(text),
        'Potential credential detected. No screenshots saved.')
      await page.evaluate(() => window.scrollTo(0, 0))
      shots[name] = await page.screenshot({
        fullPage: true, animations: 'disabled', maskColor: '#243549',
        mask: [page.locator('.environment, .mem-stats .mono, blockquote, textarea')],
      })
    }

    await page.goto(origin + '/#room/' + id)
    await visible(page.locator('.room-tags'), id)
    await visible(page.locator('.room-analysis'), model, 'Memory via Hindsight')
    const card = page.locator('.room-fact').filter({ has: page.getByRole('button', { name: fact.id, exact: true }) })
    await expand(card.locator('details'))
    await visible(card, 'Hindsight', fact.id, fact.text, 'Fact ID · ' + fact.fact_id)
    await capture('incident')

    await page.goto(origin + '/#memory/' + fact.id)
    await page.locator('.mem-map > .mem-row').getByText(fact.id, { exact: true }).waitFor()
    await visible(page.locator('.mem-sync'), 'Hindsight', 'Retained')
    const graph = page.getByRole('group', { name: 'Inspect incident connections' })
    await graph.waitFor()
    const node = graph.getByRole('button', { name: 'Recalled by · ' + id, exact: true })
    if (await node.count() === 1) await node.click()
    const fold = page.locator('.mem-fold')
    await expand(fold)
    const proof = fold.locator('.mem-proof').filter({ hasText: 'Recalled by ' + id })
    await visible(proof, 'Hindsight document · ' + fact.id, fact.text, 'Fact ID · ' + fact.fact_id)
    await capture('memory')

    if (lab) {
      await page.goto(origin + '/#lab/' + id)
      await page.getByRole('heading', { name: 'Replay results', exact: true }).waitFor()
      requireEvidence(await page.getByLabel('Select incident').inputValue() === id)
      await visible(page.locator('.ix-plan:not(.ix-on)'), model, 'No history')
      await visible(page.locator('.ix-plan.ix-on'), model, 'Hindsight', fact.id)
      const rankings = page.locator('.ix-plan summary').filter({ hasText: 'Original Groq ranking' })
      requireEvidence(await rankings.count() === 2)
      for (const summary of await rankings.all()) await summary.click()
      await capture('lab')
    }
    return shots
  } finally {
    await browser.close()
  }
}

async function main([mode, selected, ...other]) {
  requireEvidence(['--check', '--capture'].includes(mode) && !other.length &&
    (selected === undefined || incidentId.test(selected)),
    'Run node frontend/capture-live.mjs --check or --capture, optionally followed by an incident ID.')
  const evidence = await eligible(selected)
  if (mode === '--check') {
    console.log('Live evidence is eligible. Browser capture was not requested.')
    return
  }
  const shots = await images(evidence)
  const final = await eligible(evidence.id)
  requireEvidence(final.version === evidence.version && final.model === evidence.model &&
    sameFact(final.fact, evidence.fact), 'Incident evidence changed during capture. No screenshots saved.')
  const run = new Date().toISOString().replaceAll(':', '-')
  const directory = join(output, run)
  await mkdir(directory, { recursive: true, mode: 0o700 })
  for (const [name, png] of Object.entries(shots)) {
    await writeFile(join(directory, name + '.png'), png, { flag: 'wx', mode: 0o600 })
  }
  console.log('Saved ' + Object.keys(shots).length + ' screenshots under .runtime/live-screenshots/' + run)
}

main(process.argv.slice(2)).catch(error => {
  console.error(error instanceof Refusal ? error.message : 'Capture failed. Check Chrome and the current console build.')
  process.exitCode = 1
})

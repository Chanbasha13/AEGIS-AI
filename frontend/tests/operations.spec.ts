import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import type { Incident, State } from '../src/types'

// Keep these expectations independent of the catalog returned by /api/state.
// Only tests see the known effective action for each synthetic fault.
const scenarios = [
  ['database', 'Database connection exhaustion', 'checkout-api', 'drain_batch'],
  ['cpu', 'CPU saturation', 'search-index', 'limit_reindex'],
  ['memory', 'Worker memory leak', 'report-worker', 'bound_cache'],
  ['disk', 'Disk storage exhaustion', 'audit-store', 'resume_archive'],
  ['gateway', 'API gateway failure', 'api-gateway', 'refresh_routes'],
  ['network', 'Network latency', 'inventory-api', 'shift_zone'],
  ['crash', 'Service crash loop', 'order-worker', 'isolate_message'],
  ['deployment', 'Failed deployment', 'catalog-api', 'rollback_release'],
  ['payment', 'Payment processing disruption', 'payment-service', 'limit_retries'],
  ['hospital', 'Hospital appointment outage', 'appointment-api', 'rebuild_slots'],
] as const

async function snapshot(request: APIRequestContext): Promise<State> {
  const response = await request.get('/api/state')
  expect(response.ok()).toBe(true)
  return response.json()
}

test.beforeEach(async ({ request, baseURL }) => {
  expect(baseURL).toBe('http://127.0.0.1:8041')
  const state = await snapshot(request)
  expect(state.settings).toMatchObject({ org: 'browser-tests', environment: 'sandbox', cloud: false })
  expect(state.runtime.mode).toBe('Offline fallback mode')
  const reset = await request.post('/api/reset', { data: { confirm: 'RESET' } })
  expect(reset.ok()).toBe(true)
})

test.afterEach(async ({ request, baseURL }) => {
  if (baseURL !== 'http://127.0.0.1:8041') return
  expect((await snapshot(request)).runtime.usage).toEqual({})
})

async function post(request: APIRequestContext, path: string, data: object = {}): Promise<Incident> {
  const response = await request.post('/api/incidents' + path, { data })
  expect(response.ok(), path).toBe(true)
  return response.json()
}

// Set up real, persisted histories for the explorer and reports with the same API the UI uses.
async function verifiedDatabase(request: APIRequestContext, withFailure = false) {
  let record = await post(request, '', { scenario: 'database' })
  const actions = withFailure ? ['expand_pool', 'drain_batch'] : ['drain_batch']
  for (const action of actions) {
    record = await post(request, '/' + record.id + '/decide', { action, approved: true, version: record.version })
  }
  return post(request, '/' + record.id + '/verify', { confirmed: true })
}

async function openRunbook(page: Page, action: string) {
  const toggle = page.locator('[aria-controls="runbook-' + action + '"]')
  await expect(toggle).toBeVisible()
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click()
  const runbook = page.locator('#runbook-' + action)
  await expect(runbook).toBeVisible()
  return runbook
}

test('all ten simulator faults launch on the selected service and recover with explicit approval', async ({ page, request }) => {
  await page.goto('/#settings')
  await page.getByLabel('Rendering quality').selectOption('map')
  const ids = new Set<string>()
  for (const [key, title, service, action] of scenarios) {
    await test.step(title, async () => {
      await page.goto('/#simulator')
      const fault = page.locator('.scenario-grid').getByRole('button', { name: new RegExp(title) })
      await fault.click()
      await expect(fault).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByLabel('Fault to trigger')).toHaveValue(key)
      await expect(page.getByLabel('Inspect equipment')).toHaveValue(service)
      await expect(page.locator('.prepare h2')).toHaveText(title)
      const pending = page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/api/incidents'))
      await page.getByRole('button', { name: 'Trigger incident', exact: true }).click()
      const response = await pending
      expect(response.status()).toBe(201)
      const item: Incident = await response.json()
      expect(item).toMatchObject({
        scenario: key, title, service, status: 'Active', attempts: [], verified: false,
        analysis: { mode: 'offline', source: 'SQLite', engine: 'Signal rules' },
      })
      ids.add(item.id)
      await expect(page.getByLabel('Select incident')).toHaveValue(item.id)
      await expect(page.locator('.room-tags')).toContainText(service)
      await expect(page.locator('.room-identity h2')).toContainText(title)
      await expect(page.locator('.room-deps')).toContainText(item.dependencies.join(', '))
      const plan = await openRunbook(page, action)
      await plan.getByRole('button', { name: 'Approve' }).click()
      await expect(page.locator('.room-tags')).toContainText('Recovered')
      await expect(page.locator('.bay')).toContainText('Restored')
      await page.getByRole('button', { name: 'Verify recovery' }).click()
      await expect(page.locator('.room-tags')).toContainText('Verified')
    })
  }
  const { incidents } = await snapshot(request)
  expect(ids.size).toBe(scenarios.length)
  expect(incidents).toHaveLength(scenarios.length)
  for (const item of incidents) {
    expect(ids.has(item.id)).toBe(true)
    expect(item.verified).toBe(true)
    expect(item.attempts).toEqual([expect.objectContaining({ outcome: 'success' })])
  }
})

test('a stale approval cannot execute and the refreshed room can recover without retrying a failed attempt', async ({ page, request }) => {
  const item = await post(request, '', { scenario: 'database' })
  const path = '/' + item.id + '/decide'
  await page.goto('/#room/' + item.id)
  const first = await openRunbook(page, 'expand_pool')
  // Advance the actual server version between the operator click and delivery of the request.
  await page.route('**' + path, async route => {
    await post(request, path, { action: 'reroute_reads', approved: false, version: item.version })
    await route.continue()
  }, { times: 1 })
  const conflict = page.waitForResponse('**' + path)
  await first.getByRole('button', { name: 'Approve' }).click()
  expect((await conflict).status()).toBe(409)
  await expect(page.getByRole('alert')).toContainText('Incident changed')
  await expect(page.locator('[aria-controls="runbook-reroute_reads"]')).toContainText('Rejected')
  expect((await snapshot(request)).incidents[0].attempts).toEqual([])
  await page.getByRole('button', { name: 'Dismiss' }).click()
  await first.getByRole('button', { name: 'Approve' }).click()
  await expect(page.locator('[aria-controls="runbook-expand_pool"]')).toContainText('Failed this time')
  const failed = await openRunbook(page, 'expand_pool')
  await expect(failed.getByRole('button', { name: 'Approve' })).toHaveCount(0)
  const next = await openRunbook(page, 'drain_batch')
  await next.getByRole('button', { name: 'Approve' }).click()
  const feedback = 'Queued requests completed after the batch drain.'
  await page.getByLabel(/Engineer feedback/).fill(feedback)
  await page.getByRole('button', { name: 'Verify recovery' }).click()
  await expect(page.locator('.room-recovery')).toContainText('Recovery verified')
  const saved = (await snapshot(request)).incidents[0]
  expect(saved.feedback).toBe(feedback)
  expect(saved.attempts.map(a => [a.id, a.outcome])).toEqual([['expand_pool', 'failed'], ['drain_batch', 'success']])
  const report = await request.get('/api/incidents/' + item.id + '/report')
  expect(report.ok()).toBe(true)
  const body = await report.text()
  for (const value of [item.id, feedback, 'Failed — Raise connection limit', 'Successful — Pause batch jobs']) {
    expect(body).toContain(value)
  }
})

test('mobile memory navigation follows actual citations in both directions and filters verified recoveries', async ({ page, request }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  const first = await verifiedDatabase(request, true)
  // Both later incidents have one eligible predecessor, regardless of similarity tie breaks.
  const active = await post(request, '', { scenario: 'database' })
  const second = await verifiedDatabase(request)
  await page.goto('/#memory/' + first.id)
  const graph = page.locator('.mem-map')
  const detail = graph.locator('.mem-focus')
  await expect(graph.locator('.mem-head')).toContainText(first.id)
  for (const [kind, value] of [
    ['service', first.metrics.latency + ' ms p95'],
    ['component-0', first.dependencies[0]],
    ['cause', first.confirmed_cause!],
    ['outcome', first.metrics.latency + ' → ' + first.recovery!.latency + ' ms'],
    ['recall', 'SQLite record · ' + first.id],
  ]) {
    const node = graph.locator('[data-kind="' + kind + '"]')
    await node.press('Enter')
    await expect(node).toHaveAttribute('aria-pressed', 'true')
    await expect(detail).toContainText(value)
  }
  const heading = detail.locator('.mem-proof strong')
  const original = await heading.innerText()
  await graph.getByRole('button', { name: 'Next recall' }).click()
  await expect(heading).not.toHaveText(original)
  expect([original, await heading.innerText()].sort()).toEqual(['Recalled by ' + second.id, 'Recalled by ' + active.id].sort())
  await graph.getByRole('button', { name: 'Previous recall' }).click()
  await expect(heading).toHaveText(original)
  await graph.locator('summary').click()
  const links = graph.locator('.mem-fold .mem-proof')
  await expect(links).toHaveCount(2)
  await expect(links.filter({ hasText: active.id }).getByText('Inspect linked recovery')).toHaveCount(0)
  await links.filter({ hasText: second.id }).getByRole('button', { name: 'Inspect linked recovery' }).click()
  await expect(graph.locator('.mem-head')).toContainText(second.id)
  await graph.locator('[data-kind="recall"]').click()
  await expect(detail).toContainText('Recalled from ' + first.id)
  await expect(detail).toContainText('SQLite record · ' + first.id)
  const filter = page.getByLabel('Filter recovery history')
  const records = page.locator('.mem-record')
  await filter.selectOption('failed')
  await expect(records).toHaveCount(1)
  await expect(records).toContainText(first.id)
  await filter.selectOption('cloud')
  await expect(page.getByText('No recoveries match this search and filter.')).toBeVisible()
  await filter.selectOption('local')
  await expect(records).toHaveCount(2)
  await page.getByLabel('Search recoveries').fill(second.id.toLowerCase())
  await expect(records).toHaveCount(1)
  await expect(records).toHaveAttribute('aria-pressed', 'true')
})

test('tablet reports separate replay sources and filter by status, service and incident ID', async ({ page, request }) => {
  await page.setViewportSize({ width: 768, height: 1024 })
  const first = await verifiedDatabase(request, true)
  const second = await verifiedDatabase(request)
  const active = await post(request, '', { scenario: 'hospital' })
  for (const record of [first, second]) await post(request, '/' + record.id + '/compare')
  await page.goto('/#reports')
  await expect(page.locator('.ix-risk')).toContainText('2 verified cases')
  await expect(page.locator('.ix-risk')).toContainText(second.confirmed_cause!)
  const source = page.getByLabel('Comparison source')
  await source.selectOption('live')
  await expect(page.locator('.ix-meter')).toHaveCount(0)
  await expect(page.getByText(/No comparable replays/)).toBeVisible()
  await source.selectOption('offline')
  await expect(page.locator('.ix-history button')).toHaveCount(2)
  await expect(page.getByLabel('AEGIS AI top cause matches')).toHaveAttribute('max', '2')
  const search = page.getByLabel('Search incident history')
  const rows = page.locator('.ix-row')
  await search.fill('unmatched-status')
  await expect(page.getByText('No incidents match that search.')).toBeVisible()
  await search.fill(' Active ')
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText(active.id)
  await expect(rows.getByRole('link')).toHaveCount(0)
  await search.fill('CHECKOUT-API')
  await expect(rows).toHaveCount(2)
  await expect(rows.getByRole('link')).toHaveCount(2)
  await search.fill(second.id.toLowerCase())
  await expect(rows).toHaveCount(1)
  await expect(rows.getByRole('link')).toHaveAttribute('href', '/api/incidents/' + second.id + '/report')
  await rows.getByRole('button', { name: 'Replay' }).click()
  await expect(page.getByLabel('Select incident')).toHaveValue(second.id)
  await expect(page.getByRole('heading', { name: 'Replay results' })).toBeVisible()
})

test('workspace retry and saved settings carry into a narrow-screen baseline simulation', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.route('**/api/state', route => route.abort(), { times: 1 })
  await page.goto('/#settings')
  await expect(page.getByRole('alert')).toContainText('API unavailable')
  await page.getByRole('button', { name: 'Retry' }).click()
  const quality = page.getByLabel('Rendering quality')
  const memory = page.getByLabel('Use memory for new incidents')
  const reduce = page.getByLabel('Reduce motion')
  const theme = page.getByLabel('Console theme')
  await quality.selectOption('low')
  await memory.uncheck()
  await reduce.check()
  await theme.selectOption('light')
  await page.reload()
  await expect(quality).toHaveValue('low')
  await expect(memory).not.toBeChecked()
  await expect(reduce).toBeChecked()
  await expect(theme).toHaveValue('light')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await reduce.uncheck()
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'system')
  await quality.selectOption('map')
  await page.goto('/#simulator')
  await expect(page.getByLabel('Use incident memory')).not.toBeChecked()
  await page.getByLabel('Fault to trigger').selectOption('payment')
  await expect(page.getByLabel('Inspect equipment')).toHaveValue('payment-service')
  await page.getByRole('button', { name: 'Trigger incident' }).click()
  await expect(page.locator('.room-analysis')).toContainText('Memory off')
  await expect(page.getByRole('switch', { name: 'Memory' })).toHaveAttribute('aria-checked', 'false')
  await expect(page.locator('.floor')).toHaveAttribute('data-view', 'map')
})

test('entry shortcuts, workspace links, keyboard skip link and empty views', async ({ page }) => {
  const link = (name:string) => page.getByRole('link', { name, exact:true })
  const button = (name:string) => page.getByRole('button', { name, exact:true })
  await page.goto('/')
  await link('How it learns').click()
  await expect(page.locator('#process')).toBeInViewport()
  await button('Open learning laboratory').click()
  await expect(page.getByText('No incident selected')).toBeVisible()
  await button('Open simulator').click()
  await expect(page.getByLabel('Fault to trigger')).toHaveValue('database')
  await link('AEGIS AI home').click()
  for (const [i, scenario] of ['payment','hospital','deployment'].entries()) {
    await link('Use cases').click()
    await page.locator('.case-link').nth(i).click()
    await expect(page.getByLabel('Fault to trigger')).toHaveValue(scenario)
    await link('AEGIS AI home').click()
  }
  await link('Display settings').click()
  await expect(page.getByLabel('Console theme')).toBeVisible()
  await link('Skip navigation').focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('main')).toBeFocused()
  for (const title of ['Live incident room','Memory explorer','Incident simulator','Reports & analytics',
                       'Learning laboratory','Command center','Settings']) {
    await link(title).click()
    await expect(page.locator('main h1')).toHaveText(title)
    if (['Memory explorer','Reports & analytics'].includes(title)) {
      await button('Open simulator').click()
      await expect(page.getByLabel('Fault to trigger')).toBeVisible()
    }
  }
  await page.setViewportSize({width:390,height:844})
  await button('Open navigation').click()
  await button('Close navigation').click({position:{x:365,y:370}})
  await expect(button('Close navigation')).toHaveCount(0)
  await button('Open navigation').click()
  await page.keyboard.press('Escape')
  await expect(button('Close navigation')).toHaveCount(0)
})

test('camera buttons, path selection, investigation links and replay controls keep their target', async ({page,request}) => {
  const button = (name:string) => page.getByRole('button', {name, exact:true})
  const first = await verifiedDatabase(request,true)
  const active = await post(request,'',{scenario:'database'})
  const dashboard = async () => {
    await page.goto('/#dashboard')
    await expect(page.locator('.floor')).toHaveAttribute('data-view','3d')
  }
  await page.goto('/')
  await button('Investigate').click()
  await expect(page.getByLabel('Select incident')).toHaveValue(active.id)
  await dashboard()
  await button('Walk').click()
  const view = page.locator('.viewport canvas')
  for (const action of ['Step forward','Step back','Rotate right','Zoom in','Zoom out','Orbit']) {
    const before = await view.screenshot()
    await button(action).click()
    await expect.poll(async () => before.equals(await view.screenshot())).toBe(false)
  }
  await page.locator('.inspection .wires button').filter({hasText:'orders-db'}).click()
  await expect(page.getByLabel('Inspect equipment')).toHaveValue('orders-db')
  await page.getByLabel('Explore outcome').selectOption('database')
  await page.locator('.twin-foot .wires button').filter({hasText:'checkout-api'}).click()
  await expect(page.getByLabel('Inspect equipment')).toHaveValue('checkout-api')
  await page.getByLabel('Explore outcome').selectOption('observed')
  await button('Investigate incident').click()
  await expect(page.getByLabel('Select incident')).toHaveValue(active.id)
  await button('Pause').click()
  await button('Resume').click()
  await expect(button('Pause')).toBeVisible()
  await page.locator('.room-fact summary').click()
  await expect(page.locator('.room-fact details')).toContainText('Matched')
  await button(first.id).click()
  await expect(page.getByLabel('Select incident')).toHaveValue(first.id)
  await page.getByRole('button',{name:/View all .* events/}).click()
  expect(await page.locator('.room-events li').count()).toBeGreaterThan(6)
  await button('Show latest events').click()
  await expect(page.locator('.room-events li')).toHaveCount(6)
  await button('Memory explorer').click()
  await expect(page.locator('.mem-head').first()).toContainText(first.id)
  await button('Open incident').click()
  await expect(page.getByLabel('Select incident')).toHaveValue(first.id)
  await dashboard()
  await page.getByLabel('Infrastructure history').selectOption(first.id)
  await button('Open replayed incident').click()
  await expect(page.getByLabel('Select incident')).toHaveValue(first.id)
  await dashboard()
  await page.locator('.twin-foot summary').click()
  await button('Inspect record').click()
  await expect(page.locator('.mem-head').first()).toContainText(first.id)
  for(const selector of ['.queue-list button','.activity']) {
    await dashboard()
    await page.locator(selector).first().click()
    await expect(page.getByLabel('Select incident')).toHaveValue(active.id)
  }
  await dashboard()
  await page.getByLabel('Inspect equipment').selectOption('appointment-api')
  await button('Simulate failure').click()
  await expect(page.getByLabel('Fault to trigger')).toHaveValue('hospital')
  expect((await snapshot(request)).incidents).toHaveLength(2)
})

test('comparison drill-downs stay linked to their incident and evidence', async ({page,request}) => {
  const first = await verifiedDatabase(request,true)
  const second = await verifiedDatabase(request)
  const button = (name:string) => page.getByRole('button', {name, exact:true})
  await page.goto('/#dashboard')
  await button('Explore memory').click()
  await page.locator('.mem-record').filter({hasText:first.id}).click()
  await button('Replay in lab').click()
  await expect(page.getByLabel('Select incident')).toHaveValue(first.id)
  await button('Run comparison').click()
  await button('Run again').click()
  await expect(page.getByText('Replay results')).toBeVisible()
  await page.getByText(/Reproducible offline benchmark/).click()
  await expect(page.getByText('Pairs with evidence')).toBeVisible()
  for(const panel of await page.locator('.ix-plan').all()) {
    await panel.locator('summary').click()
    await expect(panel.locator('li')).toHaveCount(3)
  }
  await button('Open incident room').click()
  await expect(page.locator('main h1')).toHaveText('Live incident room')
  await expect(page.getByLabel('Select incident')).toHaveValue(first.id)
  await page.getByLabel('Select incident').selectOption(second.id)
  await expect(page).toHaveURL('/#room/'+second.id)
  await button('Compare modes').click()
  await button('Run comparison').click()
  await page.locator('.ix-plan button').filter({hasText:first.id}).click()
  await expect(page.getByLabel('Select incident')).toHaveValue(first.id)
  await page.goto('/#dashboard')
  await button('View incident history').click()
  await page.locator('.ix-history button').first().click()
  await expect(page.getByLabel('Select incident')).toHaveValue(first.id)
  await page.goto('/#reports')
  await button('View learning lab').click()
  await expect(page.getByLabel('Select incident')).toHaveValue(second.id)
  await page.goto('/#reports')
  const record = page.locator('.ix-row').filter({hasText:second.id})
  const download = page.waitForEvent('download')
  await record.getByRole('link').click()
  expect((await download).suggestedFilename()).toBe(second.id+'.md')
  await record.getByRole('button').first().click()
  await expect(page.getByLabel('Select incident')).toHaveValue(second.id)
  await button('Explore').click()
  await expect(page.locator('.mem-head').first()).toContainText(second.id)
  await expect(page.getByRole('button',{name:/Hindsight|Retry sync/})).toHaveCount(0)
})

test('a configured session cannot relabel SQLite evidence when sync and reflection fail (mock transport)', async ({page,request}) => {
  const first = await verifiedDatabase(request,true)
  const second = await verifiedDatabase(request)
  await post(request,'/'+second.id+'/compare')
  const button = (name:string) => page.getByRole('button',{name,exact:true})
  // Test only the UI contract. No key, provider URL or remote SDK is used.
  let syncState = 'Local only'
  await page.route('**/api/state', async route => {
    const data = await snapshot(request)
    data.settings.cloud = data.settings.hindsight = data.settings.groq = true
    data.runtime.mode = 'Cloud unverified'
    data.incidents.find(r=>r.id===second.id)!.retention = syncState
    await route.fulfill({json:data})
  })
  const calls:string[] = []
  await page.route(/\/api\/incidents\/[^/]+\/(retain|reflect)$/, async route => {
    expect(route.request().method()).toBe('POST')
    expect(route.request().url()).toContain('/'+second.id+'/')
    calls.push(route.request().url().split('/').at(-1)!)
    await route.fulfill({status:503,json:{detail:'Simulated upstream unavailable'}})
  })
  async function reject(name:string) {
    await button(name).click()
    await expect(page.getByRole('alert')).toContainText('Simulated upstream unavailable')
    await button('Dismiss').click()
    await expect(page.getByRole('alert')).toHaveCount(0)
  }
  await page.goto('/#room/'+second.id)
  await expect(page.locator('.room-fact')).toContainText('SQLite')
  await reject('Save to Hindsight')
  await button('Memory explorer').click()
  await expect(page.locator('.mem-stats')).toContainText('Hindsight facts cited 0')
  await reject('Save to Hindsight')
  await expect(button('Reflect with Hindsight')).toHaveCount(0)
  syncState = 'Unconfirmed'
  await page.reload()
  await reject('Retry sync')
  syncState = 'Retained'
  await page.reload()
  await reject('Reflect with Hindsight')
  await expect(page.locator('.mem-reflection')).toHaveCount(0)
  await page.locator('.mem-node[data-kind="recall"]').click()
  const proof = page.locator('.mem-focus')
  await expect(proof).toContainText('SQLite record · '+first.id)
  await expect(proof).not.toContainText('Fact ID')
  await proof.getByRole('button',{name:/checkout-api/}).click()
  await expect(page.getByLabel('Select incident')).toHaveValue(first.id)
  expect(calls).toEqual(['retain','retain','retain','reflect'])
  const real = await snapshot(request)
  expect(real.incidents.every(r=>r.retention==='Local only')).toBe(true)
})

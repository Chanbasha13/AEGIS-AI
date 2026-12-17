// Capture only the local simulator. No external navigation, existing databases or provider keys.
import { chromium, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { mkdtemp, access, rm } from 'node:fs/promises'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('../', import.meta.url))
const output = resolve(process.argv[2] || '.runtime/AEGIS-offline.mp4')
const base = 'http://127.0.0.1:8044'
const fps = 12
await access(join(root, 'frontend/dist/index.html'))
const work = await mkdtemp(join(tmpdir(), 'aegis-film-'))
const id = 'take-' + crypto.randomUUID().slice(0, 6)
const env = { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: work,
  AEGIS_DB: join(work, 'take.db'), AEGIS_ORG: 'rehearsal', AEGIS_ENV: id,
  AEGIS_CLOUD: 'false', HINDSIGHT_API_KEY: '', GROQ_API_KEY: '' }
const server = spawn('.venv/bin/python', ['-m', 'uvicorn', 'aegis.main:app', '--app-dir', 'backend',
  '--host', '127.0.0.1', '--port', '8044', '--log-level', 'warning'], { cwd: root, env, stdio: 'inherit' })
let browser, encoder, frames = 0
const read = path => fetch(base + '/api/' + path, { redirect: 'error' }).then(r => r.json())
async function ready() {
  for (let n = 0; n < 60 && server.exitCode === null; n++) {
    const state = await read('state').catch(() => null)
    if (state) {
      const { environment, cloud, groq, hindsight } = state.settings
      assert.deepEqual([environment, cloud, groq, hindsight, state.incidents.length], [id, false, false, false, 0])
      return
    }
    await sleep(200)
  }
  throw Error('Isolated server unavailable. Check port 8044.')
}
try {
  await ready()
  browser = await chromium.launch({ channel: 'chrome', env })
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, serviceWorkers: 'block' })
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort())
  page.setDefaultTimeout(8000)
  encoder = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-n', '-f', 'image2pipe',
    '-framerate', String(fps), '-vcodec', 'mjpeg', '-i', 'pipe:0', '-an', '-vf', 'fps=24,format=yuv420p',
    '-c:v', 'libx264', '-crf', '16', '-preset', 'veryfast', '-threads', '3', '-movflags', '+faststart', output],
    { stdio: ['pipe', 'ignore', 'inherit'], env })
  const finished = once(encoder, 'close')
  const button = name => page.getByRole('button', { name, exact: true })
  const visible = text => page.getByText(text, { exact: true }).first().waitFor()
  const top = () => page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  // Real browser frames held for reading. The edit is not a timer for incident resolution.
  async function shot(seconds, caption, moving = 0) {
    console.log(frames / fps, caption)
    await page.evaluate(text => {
      let strip = document.querySelector('#subtitles')
      if (!strip) {
        strip = document.createElement('aside')
        strip.id = 'subtitles'
        strip.style.cssText = 'position:fixed;inset:auto 0 0;z-index:99999;background:#091012;color:white;height:82px;display:flex;align-items:center;gap:42px;padding:0 40px;border-top:2px solid #94d8cf;pointer-events:none'
        const mark = document.createElement('b')
        mark.style.cssText = 'font:600 16px/1.45 monospace;color:#9addd3;white-space:pre'
        mark.textContent = 'AEGIS AI   /   OFFLINE\nSQLite · Scripted demo'
        strip.append(mark, document.createElement('span'))
        document.body.append(strip)
      }
      strip.lastElementChild.style.cssText = 'font:500 27px system-ui'
      strip.lastElementChild.textContent = text
      if (strip.scrollWidth > innerWidth) throw Error('Subtitle overflow')
    }, caption)
    if (!moving) await sleep(440)
    let image
    for (let i = 0; i < seconds * fps; i++) {
      if (!image || i < moving) image = await page.screenshot({ type: 'jpeg', quality: 94 })
      if (!encoder.stdin.write(image)) await once(encoder.stdin, 'drain')
      frames++
    }
  }
  async function launch(memory) {
    await page.goto(base + '/#simulator/database')
    await page.getByLabel('Use incident memory').setChecked(memory)
    if (!memory) {
      await button('Trigger incident').hover()
      await shot(3, 'Simulate a burst of checkout requests with incident memory switched off.')
    }
    await button('Trigger incident').click()
    await visible(memory ? 'Previous failure' : 'Raise connection limit')
    await top()
    return page.url()
  }
  async function recover() {
    await button('Approve').click()
    await page.getByLabel(/Engineer feedback/).fill('Rehearsal. Batch sessions drained and probes returned to normal.')
    await button('Verify recovery').hover()
  }
  async function verify() {
    await button('Verify recovery').click()
    await visible('Recovery verified')
    await top()
  }
  await page.goto(base)
  await page.locator('canvas[data-frames]').waitFor()
  await sleep(650)
  await shot(2, 'Checkout is healthy. What happens when it runs out of database connections?')
  await button('Inspect').click()
  await shot(2, 'Follow checkout-api into rack C5.', 14)
  const first = await launch(false)
  await button('Approve').hover()
  await shot(5, 'Connections time out. With no history, the rules rank a higher limit first.')
  await button('Approve').click()
  await visible('Failed this time')
  await shot(5, 'The approved change fails. Batch workers are still holding transactions open.')
  await recover()
  await shot(4, 'Pausing batch work clears the queue. Check the probes before verifying.')
  await verify()
  await shot(4, 'Verification saves both attempts and the outcome in local SQLite history.')
  const second = await launch(true)
  await shot(5, 'The fault returns. This time the plan flags the failed limit increase.')
  await button('Compare modes').click()
  await button('Run comparison').click()
  await visible('Replay results')
  await top()
  await expect(page.locator('.ix-plan').getByText(/Signal rules .* ms/)).toHaveCount(2)
  await shot(5, 'Same incident, same rules. Only the right side can use verified history.')
  await page.getByText('Replay results').scrollIntoViewIfNeeded()
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await shot(3, 'The effective action moves from second to first in this replay.')
  await page.goto(base + '/#memory')
  await page.locator('.mem-node[data-kind="recall"]').click()
  await expect(page.locator('.mem-map')).toContainText(first.split('/').pop())
  await shot(5, 'Follow the citation to the earlier incident, including the failed attempt.')
  await page.goto(second)
  await visible('Previous failure')
  await top()
  await button('Approve').hover()
  await shot(4, 'The operator still controls whether the simulator drains batch sessions.')
  await recover()
  await verify()
  await shot(4, 'One approved action restores checkout. Verify the second recovery.')
  await launch(true)
  await expect(page.locator('.room-fact')).toHaveCount(2)
  await expect(page.locator('.room-fact').filter({hasText: second.split('/').pop()})).toBeVisible()
  await page.getByRole('heading', {name:'Historical evidence'}).evaluate(e => e.scrollIntoView({block:'center'}))
  await shot(5, 'A third fault retrieves the newly verified case alongside the first.')
  await page.goto(base + '/#reports')
  await page.getByRole('heading', {name:'Reports & analytics'}).waitFor()
  await top()
  const cases = (await read('state')).incidents
  assert.deepEqual(cases.map(c => c.attempts.length), [0, 1, 2])
  assert.equal(cases[0].evidence.length, 2)
  await shot(4, 'Three faults. Two verified recoveries. The recurring risk still needs a fix.')
  assert.equal(frames, 60 * fps)
  encoder.stdin.end()
  assert.equal((await finished)[0], 0)
  console.log('Saved', output)
} finally {
  if (encoder?.exitCode === null) encoder.kill()
  await browser?.close()
  if (server.exitCode === null) {
    const closed = once(server, 'close')
    server.kill()
    await closed
  }
  await rm(work, { recursive: true, force: true })
}

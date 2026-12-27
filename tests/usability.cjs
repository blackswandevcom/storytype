// Usability test of the running app on a phone-sized touch screen and on desktop.
//   node tests/usability.cjs [url] [webkit|chromium]     needs Playwright (PLAYWRIGHT=path to the module)
const pw = require(process.env.PLAYWRIGHT || 'playwright')
const URL_ = process.argv[2] || 'http://localhost:4173/storytype/'
const ENGINE = process.argv[3] || 'chromium'
const SHOTS = process.env.SHOTS
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'
let bad = 0
const ok = (name, pass, info = '') => { if (!pass) bad++; console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}`, pass ? '' : info) }

// A fake visualViewport: a desktop browser has no on-screen keyboard. iOS keeps the layout
// viewport full height, shrinks the visual one and pans it (offsetTop).
const fakeViewport = () => {
  const vv = new EventTarget(); let h = null, top = 0
  Object.defineProperties(vv, {
    height: { get: () => h ?? innerHeight }, width: { get: () => innerWidth }, scale: { get: () => 1 },
    offsetTop: { get: () => top }, offsetLeft: { get: () => 0 }, pageTop: { get: () => top }
  })
  Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true })
  window.__kb = (height, pan) => { h = height ? innerHeight - height : null; top = pan || 0; vv.dispatchEvent(new Event('resize')); vv.dispatchEvent(new Event('scroll')) }
}
const box = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, b: r.bottom, r: r.right } }, sel)
const state = (p) => p.evaluate(() => ({ editing: document.activeElement?.classList.contains('editable') || false, selected: String(getSelection()), sheet: !!document.querySelector('.msheet'), sizes: [...document.querySelectorAll('.editable span')].map((s) => [s.textContent, parseFloat(getComputedStyle(s).fontSize)]) }))

async function drag(p, from, to, steps = 8) {
  await p.mouse.move(from.x, from.y); await p.mouse.down()
  for (let i = 1; i <= steps; i++) { await p.mouse.move(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps); await p.waitForTimeout(16) }
  await p.mouse.up(); await p.waitForTimeout(250)
}
const mid = (b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })

;(async () => {
  const browser = await pw[ENGINE].launch(ENGINE === 'chromium' ? { args: [`--user-agent=${UA}`] } : {})
  const shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${ENGINE}-${n}.png` }) }
  const open = async (viewport, mobile) => {
    const c = await browser.newContext({ viewport, hasTouch: mobile, isMobile: mobile, userAgent: UA, serviceWorkers: 'block', acceptDownloads: true })
    const p = await c.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', (e) => ok('no page error', false, e.message))
    await p.addInitScript(fakeViewport); await p.goto(URL_, { waitUntil: 'load' }); await p.waitForSelector('.fchip, .font-trigger'); await p.waitForTimeout(900)
    return p
  }
  const tap = async (p, x, y) => { await p.touchscreen.tap(x, y); await p.waitForTimeout(250) }
  const dock = (p, i) => p.locator('.mdock-item').nth(i).tap().then(() => p.waitForTimeout(350))

  /* ------------------------------------------------------------- phone */
  let p = await open({ width: 390, height: 844 }, true)
  let st = await box(p, '.stage')
  const near = (b, x, y) => b && Math.abs(b.x + b.w / 2 - x) < 2 && Math.abs(b.y + b.h / 2 - y) < 3
  let ph = await box(p, '.editable-placeholder')
  ok('hint is one line in the exact centre', near(ph, 195, st.y + st.h / 2) && ph.h < 45, JSON.stringify({ ph, st })); await shot(p, 'empty')
  ok('paste button is centred', Math.abs((await box(p, '.paste-btn')).x + (await box(p, '.paste-btn')).w / 2 - 195) < 2)
  await tap(p, 200, st.y + 90); await shot(p, 'caret')
  const cr = await p.evaluate(() => { const e = document.querySelector('.editable > p').getBoundingClientRect(); return { x: e.x, y: e.y, w: e.width, h: e.height } })
  ok('caret starts in the centre', Math.abs(cr.x + cr.w / 2 - 195) < 2 && Math.abs(cr.y + cr.h / 2 - st.y - st.h / 2) < 8, JSON.stringify({ cr, st }))
  await p.evaluate(() => { const d = new DataTransfer(); d.setData('text/plain', 'متن کپی شده'); d.setData('text/html', '<b style="color:#000">متن کپی شده</b>'); document.querySelector('.editable').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })) }); await p.waitForTimeout(250)
  ok('system paste works, as plain text', (await p.locator('.editable').innerText()).trim() === 'متن کپی شده' && !(await p.locator('.editable b, .editable strong').count()), await p.locator('.editable').innerHTML())
  await p.keyboard.press('ControlOrMeta+A'); await p.keyboard.press('Backspace'); await tap(p, 200, st.y + 20); await p.waitForTimeout(150)
  const clip = (v) => p.evaluate((t) => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: () => (t === null ? Promise.reject(new Error('no')) : Promise.resolve(t)) } }), v)
  await clip(null); await p.locator('.paste-btn').tap(); await p.waitForTimeout(200); ok('refused paste explains what to do', await p.locator('.toast').count())
  await clip('یک خط بلندتر\nخط دو'); await p.locator('.paste-btn').tap(); await p.waitForTimeout(300)
  ok('paste button puts the text on the canvas', /بلندتر\s+خط دو/.test(await p.locator('.editable').innerText()) && !(await p.locator('.paste-btn').count()), await p.locator('.editable').innerHTML()); await shot(p, 'pasted')
  await p.waitForTimeout(400)
  const lines = await p.evaluate(() => [...document.querySelectorAll('.editable span')].map((e) => { const r = document.createRange(); r.selectNodeContents(e); const b = r.getBoundingClientRect(); return b.x + b.width / 2 }))
  ok('each pasted line is centred', lines.length === 2 && lines.every((c) => Math.abs(c - 195) < 1.5), JSON.stringify(lines))
  await dock(p, 1); await p.locator('.msheet .seg').first().locator('button').first().tap(); await p.waitForTimeout(150)
  const al = await p.evaluate(() => { const [a, b] = [...document.querySelectorAll('.editable span')].map((e) => e.getBoundingClientRect()); return Math.abs(a.right - b.right) })
  ok('alignment buttons align the lines', al < 1.5, al); await p.locator('.msheet .seg').first().locator('button').nth(1).tap(); await p.locator('.msheet-close').tap(); await p.locator('.mdock-item').last().scrollIntoViewIfNeeded(); await p.waitForTimeout(250)
  ph = await box(p, '.text-box'); ok('pasted text is centred', near(ph, 195, st.y + st.h / 2), JSON.stringify(ph))
  await tap(p, 195, st.y + st.h / 2); await p.keyboard.press('ControlOrMeta+A'); await p.keyboard.press('Backspace'); await tap(p, 200, st.y + 20)
  await tap(p, 200, st.y + 90)
  ok('tap on the canvas starts typing', (await state(p)).editing)
  for (const [name, pan] of [['not panned', 0], ['half panned', 160], ['fully panned', 336]]) {
    await p.evaluate((v) => window.__kb(336, v), pan); await p.waitForTimeout(350)
    const e = await box(p, '.editable'), d = await box(p, '.mdock'), top = pan, bottom = pan + 508
    ok(`keyboard open, ${name}: text visible above the bars`, e.y >= top && e.b <= d.y, JSON.stringify({ e, d, top }))
    ok(`keyboard open, ${name}: toolbar visible above the keyboard`, d.y >= top && d.b <= bottom, JSON.stringify({ d, bottom }))
  }
  await p.keyboard.type('سلام دنیا Hello', { delay: 20 }); await p.waitForTimeout(300); await shot(p, 'keyboard')
  ok('typed text is complete', (await p.locator('.editable').innerText()).trim() === 'سلام دنیا Hello')
  for (let i = 0; i < 14; i++) { await p.keyboard.press('Enter'); await p.keyboard.type('خط') }
  await p.waitForTimeout(400)
  const caret = await p.evaluate(() => { const r = getSelection().getRangeAt(0).getBoundingClientRect(); return { y: r.y, b: r.bottom } }), dk = await box(p, '.mdock')
  ok('long text: the line being typed stays visible', caret.y >= 336 && caret.b <= dk.y, JSON.stringify({ caret, dk }))
  await p.keyboard.press('ControlOrMeta+A'); await p.keyboard.type('سلام دنیا Hello', { delay: 20 })
  st = await box(p, '.stage'); await tap(p, st.x + 200, st.y + 14); await p.evaluate(() => window.__kb(0, 0)); await p.waitForTimeout(350)
  ok('tap on the empty canvas ends typing', !(await state(p)).editing)

  let a = await box(p, '.text-box'); await drag(p, mid(a), { x: mid(a).x + 60, y: mid(a).y - 130 })
  let b = await box(p, '.text-box'), s = await state(p)
  ok('dragging moves the text', Math.abs(b.x - a.x - 60) < 9 && Math.abs(b.y - a.y + 130) < 9, JSON.stringify({ a, b }))
  ok('dragging selects nothing and does not start typing', !s.selected && !s.editing, JSON.stringify(s))
  const h = await box(p, '.handle-se'); const before = s.sizes[0]?.[1]
  if (h) { await drag(p, mid(h), { x: mid(h).x + 50, y: mid(h).y + 40 }); s = await state(p) }
  ok('dragging a corner makes the text larger', h && s.sizes[0][1] > before * 1.2, JSON.stringify(s.sizes)); await shot(p, 'moved')

  if (ENGINE === 'chromium') {
    const cdp = await p.context().newCDPSession(p); st = await box(p, '.stage'); const c = mid(st), was = (await state(p)).sizes[0]?.[1]
    const t = (type, d) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: c.x - d, y: c.y, id: 0 }, { x: c.x + d, y: c.y, id: 1 }] })
    await t('touchStart', 40); for (let d = 45; d <= 80; d += 5) { await t('touchMove', d); await p.waitForTimeout(16) } await t('touchEnd'); await p.waitForTimeout(200)
    s = await state(p); ok('pinch makes the text larger', s.sizes[0]?.[1] > was * 1.5 && !s.editing, JSON.stringify([was, s]))
    const v0 = (await state(p)).sizes[0]?.[1], vb = await box(p, '.vslider-hit'), y0 = vb.y + vb.h * 0.6
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: vb.x + 20, y: y0 }] })
    for (let i = 1; i <= 8; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: vb.x + 20, y: y0 + i * 8 }] }); await p.waitForTimeout(16) }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await p.waitForTimeout(200); s = await state(p)
    ok('size slider by touch: size changes, nothing selected, no typing', s.sizes[0]?.[1] !== v0 && !s.selected && !s.editing, JSON.stringify([v0, s]))
  }
  let v = await box(p, '.vslider-hit'); await drag(p, { x: v.x + 20, y: v.y + v.h * 0.8 }, { x: v.x + 20, y: v.y + v.h * 0.55 }); s = await state(p)
  ok('size slider: nothing selected, no typing', !s.selected && !s.editing, JSON.stringify(s))
  ok('size slider: text follows the slider', Math.abs(s.sizes[0]?.[1] - parseFloat(await p.locator('.vslider-val').innerText())) < 1, JSON.stringify(s.sizes))

  // slider while the keyboard is open: the layout must not jump under the finger
  a = await box(p, '.text-box'); await tap(p, mid(a).x, mid(a).y); ok('tap on the text starts typing', (await state(p)).editing)
  await p.evaluate(() => window.__kb(336, 160)); await p.waitForTimeout(350); v = await box(p, '.vslider-hit')
  await drag(p, { x: v.x + 20, y: v.y + v.h * 0.7 }, { x: v.x + 20, y: v.y + v.h * 0.6 }); s = await state(p)
  ok('size slider with the keyboard open keeps typing on and selects nothing', s.editing && !s.selected, JSON.stringify(s))
  await dock(p, 1); ok('opening a panel ends typing', !(await state(p)).editing); await p.evaluate(() => window.__kb(0, 0)); await p.waitForTimeout(350)

  const names = ['text', 'layout', 'color', 'box', 'text shadow', 'drop shadow', 'outline', 'canvas', 'presets', 'language', 'settings']
  await p.locator('.msheet-close').tap(); await p.locator('.mdock-item').last().tap(); await p.waitForTimeout(300)
  for (let i = 0; i < names.length; i++) {
    await dock(p, i); const e = await box(p, '.text-box'), m = await box(p, '.msheet'), t = await box(p, '.topbar')
    ok(`${names[i]} panel: text stays visible`, m && e.y >= t.b && e.b <= m.y, JSON.stringify({ e, m }))
  }
  await dock(p, 1); let l0 = await p.evaluate(() => getComputedStyle(document.querySelector('.editable')).letterSpacing)
  const tr = await box(p, '.msheet .row:last-child .slider-track'); await p.mouse.move(tr.x + tr.w * 0.2, tr.y + 20); await p.mouse.down(); await p.mouse.move(tr.x + tr.w * 0.4, tr.y + 20, { steps: 4 }); await p.waitForTimeout(80)
  ok('a setting shows live while its slider moves', (await p.evaluate(() => getComputedStyle(document.querySelector('.editable')).letterSpacing)) !== l0); await p.mouse.up(); await shot(p, 'panel')
  st = await box(p, '.stage'); a = await box(p, '.text-box'); await drag(p, { x: 200, y: st.y + 30 }, { x: 200, y: st.y + 70 }); b = await box(p, '.text-box')
  ok('text can be moved while a panel is open', b.y - a.y > 25 && (await state(p)).sheet, JSON.stringify({ a, b }))
  await tap(p, 200, st.y + 20); s = await state(p); ok('tap outside closes the panel without starting to type', !s.sheet && !s.editing, JSON.stringify(s))
  await dock(p, 0); await tap(p, 200, 25); ok('tap on the top bar closes the panel', !(await state(p)).sheet)
  await dock(p, 2); if (!(await state(p)).sheet) await dock(p, 2)
  await p.locator('.msheet .color-swatch').first().tap(); await p.waitForTimeout(250)
  const cp = await box(p, '.color-pop'); a = await box(p, '.text-box'); ok('color picker does not cover the text', cp && (a.b <= cp.y || a.y >= cp.b), JSON.stringify({ cp, a }))
  const sv = await box(p, '.cp-sv'); await p.mouse.click(sv.x + sv.w * 0.9, sv.y + 20); await p.waitForTimeout(150)
  ok('picked color shows on the text', (await p.evaluate(() => getComputedStyle(document.querySelector('.editable span')).color)) !== 'rgb(255, 255, 255)'); await shot(p, 'color')
  await tap(p, 200, st.y + 20); ok('tap outside closes the color picker', !(await box(p, '.color-pop'))); if ((await state(p)).sheet) await tap(p, 200, st.y + 20)
  const dl = p.waitForEvent('download', { timeout: 25000 }).catch(() => null)
  await p.evaluate(() => { navigator.share = undefined; navigator.canShare = undefined }); await dock(p, 11); const d = await dl; ok('PNG is saved', d)
  if (d && SHOTS) await d.saveAs(`${SHOTS}/${ENGINE}-out.png`)
  await p.context().close()

  /* ------------------------------------------------------------- small phone */
  p = await open({ width: 360, height: 640 }, true); await tap(p, 180, 150); await p.keyboard.type('Hello'); await p.evaluate(() => window.__kb(280, 200)); await p.waitForTimeout(350)
  a = await box(p, '.text-box'); let q = await box(p, '.mdock'); ok('small phone: text visible with the keyboard', a.y >= 200 && a.b <= q.y && q.b <= 560, JSON.stringify({ a, q }))
  await dock(p, 4); await p.evaluate(() => window.__kb(0, 0)); await p.waitForTimeout(350); a = await box(p, '.text-box'); q = await box(p, '.msheet'); ok('small phone: text visible with a panel', a.b <= q.y, JSON.stringify({ a, q })); await shot(p, 'small'); await p.context().close()

  /* ------------------------------------------------------------- one selected word on a phone */
  p = await open({ width: 390, height: 844 }, true); await tap(p, 200, 150); await p.keyboard.type('Hello brave world', { delay: 15 }); await p.evaluate(() => window.__kb(336, 160))
  await p.evaluate(() => { const t = document.querySelector('.editable span').firstChild; getSelection().setBaseAndExtent(t, 6, t, 11) }); await p.waitForTimeout(250)
  await dock(p, 0); await p.evaluate(() => window.__kb(0, 0)); await p.waitForTimeout(350)
  const wt = await box(p, '.msheet .slider-track'); await p.touchscreen.tap(wt.x + wt.w * 0.95, wt.y + 20); await p.waitForTimeout(300); await shot(p, 'word')
  const wp = await p.evaluate(() => [...document.querySelectorAll('.editable span')].map((x) => [x.textContent, getComputedStyle(x).fontWeight]))
  ok('phone: a panel styles only the selected word', wp.length === 3 && +wp[1][1] > 700 && +wp[0][1] === 400 && !(await state(p)).editing, JSON.stringify(wp))
  await tap(p, 200, 80); v = await box(p, '.vslider-hit'); await drag(p, { x: v.x + 20, y: v.y + v.h * 0.7 }, { x: v.x + 20, y: v.y + v.h * 0.6 }); s = await state(p)
  ok('phone: after a tap outside, a change styles the whole text again', s.sizes.every((x) => x[1] === s.sizes[0][1] && x[1] !== 16), JSON.stringify(s.sizes)); await p.context().close()

  /* ------------------------------------------------------------- desktop */
  p = await open({ width: 1280, height: 800 }, false); st = await box(p, '.stage'); await p.mouse.click(mid(st).x, st.y + 150); await p.keyboard.type('Hello brave world', { delay: 15 })
  await p.evaluate(() => { const t = document.querySelector('.editable span').firstChild; getSelection().setBaseAndExtent(t, 6, t, 11) }); await p.waitForTimeout(150)
  const w = await box(p, '.panel .slider-track'); await drag(p, { x: w.x + w.w * 0.4, y: w.y + 20 }, { x: w.x + w.w * 0.95, y: w.y + 20 })
  const weights = await p.evaluate(() => [...document.querySelectorAll('.editable span')].map((x) => [x.textContent, getComputedStyle(x).fontWeight]))
  ok('desktop: a selected word is styled alone', weights.length === 3 && +weights[1][1] > 700 && +weights[0][1] === 400, JSON.stringify(weights))
  v = await box(p, '.vslider-hit'); await drag(p, { x: v.x + 20, y: v.y + v.h * 0.8 }, { x: v.x + 20, y: v.y + v.h * 0.4 }); s = await state(p)
  ok('desktop: size slider changes only the selected word', s.sizes[1]?.[1] > 40 && s.sizes[0][1] === 16, JSON.stringify(s.sizes))
  await p.mouse.click(st.x + 200, st.y + 30); if ((await state(p)).editing) await p.mouse.click(st.x + 200, st.y + 30)
  a = await box(p, '.text-box'); await drag(p, mid(a), { x: mid(a).x + 150, y: mid(a).y + 100 }); b = await box(p, '.text-box'); s = await state(p)
  ok('desktop: text can be dragged', Math.abs(b.x - a.x - 150) < 9 && !s.selected, JSON.stringify({ a, b, s }))
  const hh = await box(p, '.handle-se'), z = s.sizes.map((x) => x[1]); if (hh) await drag(p, mid(hh), { x: mid(hh).x + 60, y: mid(hh).y + 30 }); s = await state(p)
  ok('desktop: a corner scales mixed sizes together', hh && s.sizes[0][1] > z[0] && Math.abs(s.sizes[1][1] / s.sizes[0][1] - z[1] / z[0]) < 0.15, JSON.stringify([z, s.sizes])); await shot(p, 'desktop')
  await browser.close(); console.log(bad ? `${bad} problem(s)` : 'all good'); process.exit(bad ? 1 : 0)
})().catch((e) => { console.error('STOPPED', e.message.slice(0, 400)); process.exit(2) })

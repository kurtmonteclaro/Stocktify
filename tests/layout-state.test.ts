import assert from 'node:assert/strict'
import {test} from 'node:test'
import {runInNewContext} from 'node:vm'
import {LAYOUT_BOOT,LAYOUT_KEY,parseLayout} from '../lib/layout-state'

function boot(saved: string | null, search = '') {
  const dataset: Record<string, string> = {}
  const styles: { id: string; textContent: string }[] = []
  runInNewContext(LAYOUT_BOOT, {
    URLSearchParams,
    location: { search },
    localStorage: { getItem: (key: string) => (key === LAYOUT_KEY ? saved : null) },
    document: { documentElement: { dataset }, createElement: () => ({}), head: { appendChild: (el: any) => styles.push(el) } },
  })
  return { dataset, css: styles[0]?.textContent || '' }
}

test('a saved layout is read back and anything unexpected is dropped', () => {
  assert.deepEqual(parseLayout('{"density":"ultra","rail":true,"panels":{"orders":false,"x":"yes"},"pins":{"orders":true}}'), {
    density: 'ultra',
    rail: true,
    panels: { orders: false },
    pins: { orders: true },
  })
  for (const bad of [null, '', 'nope', '[]', '3', 'null']) assert.equal(parseLayout(bad), null)
  assert.deepEqual(parseLayout('{"panels":[1],"density":"huge"}'), { density: 'dense', rail: false, panels: {}, pins: {} })
})

test('a shared link cannot add its own styles to the page', () => {
  const evil = '"]{}body{display:none}[x="'
  const text = JSON.stringify({ panels: { [evil]: false, orders: false } })
  assert.deepEqual(parseLayout(text)?.panels, { orders: false })
  const { css } = boot(null, '?layout=' + encodeURIComponent(text))
  assert.ok(css.includes('[data-panel="orders"]'))
  assert.ok(!css.includes('}body{'))
})

test('the saved layout is applied before the first paint', () => {
  const { dataset, css } = boot('{"density":"ultra","rail":true,"panels":{"orders":false,"po-recent":true}}')
  assert.deepEqual(dataset, { density: 'ultra', rail: 'on' })
  assert.match(css, /\[data-panel="orders"\]>\.cpanel-body\{display:none/)
  assert.match(css, /\[data-panel="po-recent"\]>\.cpanel-body\{display:block/)
  assert.equal(boot('broken').css, '')
  // A damaged link falls back to what this device saved.
  assert.equal(boot('{"density":"ultra"}', '?layout=oops').dataset.density, 'ultra')
})

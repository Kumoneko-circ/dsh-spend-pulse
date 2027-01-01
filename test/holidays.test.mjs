import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../index.js'

const OFFICIAL_ROUTE = { provider: 'deepseek-official', model: 'deepseek-flash' }
const ONE_MILLION_INPUT = {
  inputTokens: 1_000_000,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
}

/** Register both projections against a minimal registry and return them by key. */
async function definitions(rawConfig) {
  const registered = new Map()
  await apply({
    sessionProjections: {
      async register(definition) {
        registered.set(definition.key, definition)
        return { dispose: async () => {} }
      },
    },
  }, rawConfig)
  return registered
}

/** Price one million cache-miss input tokens at the given instant. */
function priceAt(definition, iso) {
  let state = definition.init({}, 0)
  state = definition.apply(state, {
    type: 'request/context',
    time: Date.parse(iso) - 1,
    data: OFFICIAL_ROUTE,
  })
  state = definition.apply(state, {
    type: 'assistant/message',
    time: Date.parse(iso),
    data: { turn: 1, step: 1, message: {}, stream: [], usage: ONE_MILLION_INPUT },
  })
  return definition.wire.view(state)
}

test('2027 official days off use off-peak pricing', async () => {
  const defs = await definitions()
  const allDaysOff = [
    '2027-01-01T10:00:00+08:00',
    '2027-01-03T10:00:00+08:00',
    '2027-02-05T10:00:00+08:00',
    '2027-02-08T10:00:00+08:00',
    '2027-02-13T10:00:00+08:00',
    '2027-04-05T10:00:00+08:00',
    '2027-05-03T10:00:00+08:00',
    '2027-06-09T10:00:00+08:00',
    '2027-09-15T10:00:00+08:00',
    '2027-10-01T10:00:00+08:00',
    '2027-10-07T10:00:00+08:00',
  ]
  for (const iso of allDaysOff) {
    const view = priceAt(defs.get('spendPulse'), iso)
    assert.equal(view.turns['1'].cost, 1, `${iso} should be off-peak`)
    assert.equal(view.exact, true, `${iso} should use the covered calendar year`)
  }
})

test('2027 ordinary weekdays remain peak-priced', async () => {
  const defs = await definitions()
  for (const iso of [
    '2027-02-04T10:00:00+08:00',
    '2027-02-15T10:00:00+08:00',
    '2027-06-10T10:00:00+08:00',
    '2027-10-08T10:00:00+08:00',
  ]) {
    const view = priceAt(defs.get('spendPulse'), iso)
    assert.equal(view.turns['1'].cost, 2, `${iso} should be peak-priced`)
    assert.equal(view.exact, true, `${iso} should still use the covered calendar year`)
  }
})

test('years outside the built-in calendar stay estimates until configured', async () => {
  const iso = '2028-01-03T10:00:00+08:00'
  const defs = await definitions()
  const estimated = priceAt(defs.get('spendPulse'), iso)
  assert.equal(estimated.turns['1'].cost, 2)
  assert.equal(estimated.exact, false)

  const configured = await definitions({ holidays: ['2028-01-03'] })
  const exact = priceAt(configured.get('spendPulse'), iso)
  assert.equal(exact.turns['1'].cost, 1)
  assert.equal(exact.exact, true)
})

test('both projections invalidate checkpoints written before the 2027 calendar', async () => {
  const defs = await definitions()
  assert.equal(defs.get('spendPulse').stateVersion, 3)
  assert.equal(defs.get('spendTotals').stateVersion, 3)
})

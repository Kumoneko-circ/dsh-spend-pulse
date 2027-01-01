/**
 * dsh-spend-pulse — Host half.
 *
 * Two session projections fold provider-reported token usage into money:
 *
 * - `spendPulse`: per-turn tokens and cost plus the cumulative cost through
 *   that turn, read by the per-turn line under each reply. Excluded from
 *   Session summaries.
 * - `spendTotals`: totals plus a small per-day cost map, included in Session
 *   summaries so the sidebar can sum today's spend across every Session.
 *
 * Pricing follows DeepSeek's published rule: tokens × unit price, with the
 * Beijing-time weekday peak windows (09:00–12:00, 14:00–18:00) doubled, and
 * weekends plus China public holidays at the off-peak price. Every Assistant
 * settlement is bucketed at its own timestamp by provider, model, and
 * peak/off-peak window, so a turn that crosses a window boundary or changes
 * model is still priced per event.
 *
 * A turn is marked `exact` — the Client then drops the `≈` — only when its
 * provider is DeepSeek official, its model has a built-in official price entry,
 * and its year is covered by the holiday calendar. Everything else keeps `≈`.
 *
 * Wallet-delta calibration was tried and dropped: the platform balance posts
 * in delayed batches (observed: unchanged for 22 s, then a later drop covering
 * several turns), so it cannot attribute a charge to one turn.
 *
 * Prices are CNY per 1M tokens. The account balance shown by the Client is
 * still the authoritative wallet figure.
 */

/** China public holidays (days off) that make a weekday off-peak. */
const DEFAULT_HOLIDAY_RANGES = {
  2025: [
    ['2025-01-01', '2025-01-01'],
    ['2025-01-28', '2025-02-04'],
    ['2025-04-04', '2025-04-06'],
    ['2025-05-01', '2025-05-05'],
    ['2025-05-31', '2025-06-02'],
    ['2025-10-01', '2025-10-08'],
  ],
  2026: [
    ['2026-01-01', '2026-01-03'],
    ['2026-02-15', '2026-02-23'],
    ['2026-04-04', '2026-04-06'],
    ['2026-05-01', '2026-05-05'],
    ['2026-06-19', '2026-06-21'],
    ['2026-09-25', '2026-09-27'],
    ['2026-10-01', '2026-10-07'],
  ],
  // 国办发明电〔2026〕10号：
  // https://www.gov.cn/gongbao/2026/issue_13106/202611/content_7086651.html
  2027: [
    ['2027-01-01', '2027-01-03'],
    ['2027-02-05', '2027-02-13'],
    ['2027-04-03', '2027-04-05'],
    ['2027-05-01', '2027-05-05'],
    ['2027-06-09', '2027-06-09'],
    ['2027-09-15', '2027-09-15'],
    ['2027-10-01', '2027-10-07'],
  ],
}

/** Off-peak CNY prices per 1M tokens, matched case-insensitively against the model id. */
const DEFAULTS = {
  currency: '¥',
  peakMultiplier: 2,
  peakWindows: [[9, 12], [14, 18]],
  peakWeekdaysOnly: true,
  modelPrices: {
    'v4-pro': { cacheHit: 0.15, cacheMiss: 4.5, output: 13.5 },
    flash: { cacheHit: 0.02, cacheMiss: 1, output: 4 },
    chat: { cacheHit: 0.5, cacheMiss: 2, output: 8 },
    reasoner: { cacheHit: 0.5, cacheMiss: 2, output: 8 },
  },
  fallbackPrice: { cacheHit: 0.5, cacheMiss: 2, output: 8 },
  summaryDays: 7,
  /** Providers whose prices the built-in table represents exactly. */
  exactProviders: ['deepseek-official'],
  /** Model keys with an official price entry; match is substring, lower-case. */
  exactModels: ['flash', 'v4-pro'],
}

/** Expand inclusive YYYY-MM-DD ranges into a set of day keys. */
function expandHolidayRanges(ranges) {
  const days = new Set()
  for (const [start, end] of ranges) {
    const cursor = new Date(`${start}T00:00:00Z`)
    const last = new Date(`${end}T00:00:00Z`)
    if (Number.isNaN(cursor.getTime()) || Number.isNaN(last.getTime())) continue
    while (cursor <= last) {
      days.add(cursor.toISOString().slice(0, 10))
      cursor.setUTCDate(cursor.getUTCDate() + 1)
    }
  }
  return days
}

/** Resolve a partial row config over the defaults, keeping price entries complete. */
function resolveConfig(raw) {
  const config = raw !== null && typeof raw === 'object' ? raw : {}
  const number = (candidate, fallback) =>
    typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= 0 ? candidate : fallback
  const fallbackPrice = {
    cacheHit: number(config.fallbackPrice?.cacheHit, DEFAULTS.fallbackPrice.cacheHit),
    cacheMiss: number(config.fallbackPrice?.cacheMiss, DEFAULTS.fallbackPrice.cacheMiss),
    output: number(config.fallbackPrice?.output, DEFAULTS.fallbackPrice.output),
  }
  const price = (value, base) => {
    const source = value !== null && typeof value === 'object' ? value : {}
    return {
      cacheHit: number(source.cacheHit, base.cacheHit),
      cacheMiss: number(source.cacheMiss, base.cacheMiss),
      output: number(source.output, base.output),
    }
  }
  const modelPrices = new Map()
  const declared = config.modelPrices !== null && typeof config.modelPrices === 'object'
    ? config.modelPrices
    : DEFAULTS.modelPrices
  for (const [needle, value] of Object.entries(declared)) {
    const key = needle.trim().toLowerCase()
    if (key !== '') modelPrices.set(key, price(value, fallbackPrice))
  }
  const windows = Array.isArray(config.peakWindows) ? config.peakWindows : DEFAULTS.peakWindows
  const peakWindows = windows
    .filter(window => Array.isArray(window) && window.length === 2)
    .map(([start, end]) => [Number(start), Number(end)])
    .filter(([start, end]) => Number.isFinite(start) && Number.isFinite(end) && start < end)
  const positive = (candidate, fallback) =>
    typeof candidate === 'number' && Number.isFinite(candidate) && candidate > 0 ? candidate : fallback

  const holidays = expandHolidayRanges(Object.values(DEFAULT_HOLIDAY_RANGES).flat())
  if (Array.isArray(config.holidays)) {
    for (const day of config.holidays) {
      if (typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)) holidays.add(day)
    }
  }
  const calendarYears = new Set([...holidays].map(day => day.slice(0, 4)))

  const exactProviders = new Set(
    (Array.isArray(config.exactProviders) ? config.exactProviders : DEFAULTS.exactProviders)
      .filter(provider => typeof provider === 'string' && provider !== '')
      .map(provider => provider.toLowerCase()),
  )
  const exactModelKeys = (Array.isArray(config.exactModels) ? config.exactModels : DEFAULTS.exactModels)
    .filter(model => typeof model === 'string' && model !== '')
    .map(model => model.toLowerCase())

  return {
    currency: typeof config.currency === 'string' && config.currency !== '' ? config.currency : DEFAULTS.currency,
    peakMultiplier: positive(config.peakMultiplier, DEFAULTS.peakMultiplier),
    peakWindows: peakWindows.length > 0 ? peakWindows : DEFAULTS.peakWindows.map(window => [...window]),
    peakWeekdaysOnly: typeof config.peakWeekdaysOnly === 'boolean' ? config.peakWeekdaysOnly : DEFAULTS.peakWeekdaysOnly,
    modelPrices,
    fallbackPrice,
    summaryDays: Math.max(1, Math.min(60, Math.floor(positive(config.summaryDays, DEFAULTS.summaryDays)))),
    holidays,
    calendarYears,
    exactProviders,
    exactModelKeys,
  }
}

/** Price entry for one model id: first declared needle contained in the id, else the fallback. */
function priceOf(model, config) {
  if (typeof model === 'string' && model !== '') {
    const normalized = model.toLowerCase()
    for (const [needle, price] of config.modelPrices) {
      if (normalized.includes(needle)) return price
    }
  }
  return config.fallbackPrice
}

/** Cached Beijing-time clock parts per hour bucket. */
const clockCache = new Map()
let clockFormatter
function beijingClock(ms) {
  if (!Number.isFinite(ms)) return { weekday: 'Mon', hour: 12, minute: 0, dayKey: '', year: '' }
  const bucket = Math.floor(ms / 3_600_000)
  const cached = clockCache.get(bucket)
  if (cached !== undefined) return cached
  clockFormatter ??= new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    hourCycle: 'h23',
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
  const parts = Object.fromEntries(clockFormatter.formatToParts(new Date(ms)).map(part => [part.type, part.value]))
  const year = parts.year ?? '1970'
  const value = {
    weekday: parts.weekday ?? 'Mon',
    hour: Number(parts.hour ?? '12'),
    minute: Number(parts.minute ?? '0'),
    dayKey: `${year}-${parts.month ?? '01'}-${parts.day ?? '01'}`,
    year,
  }
  if (clockCache.size > 512) clockCache.clear()
  clockCache.set(bucket, value)
  return value
}

/** Whether one instant falls inside a peak window. */
function isPeak(ms, config) {
  const clock = beijingClock(ms)
  if (config.holidays.has(clock.dayKey)) return false
  if (config.peakWeekdaysOnly && (clock.weekday === 'Sat' || clock.weekday === 'Sun')) return false
  const minutes = clock.hour * 60 + clock.minute
  return config.peakWindows.some(([start, end]) => minutes >= start * 60 && minutes < end * 60)
}

/** Whether a provider/model/year route is covered by the official price rules. */
function isExactRoute(provider, model, time, config) {
  if (typeof provider !== 'string' || typeof model !== 'string') return false
  if (!config.exactProviders.has(provider.toLowerCase())) return false
  const normalized = model.toLowerCase()
  if (!config.exactModelKeys.some(key => normalized.includes(key))) return false
  return config.calendarYears.has(beijingClock(time).year)
}

/** Round to a fixed number of decimal places without exponent surprises. */
function round(value, places) {
  const factor = 10 ** places
  return Math.round(value * factor) / factor
}

/** Non-negative finite number or the fallback. */
function count(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
}

const BUCKETS = ['in', 'out', 'cacheRead', 'cacheWrite']

function normalizeBuckets(raw) {
  const source = raw !== null && typeof raw === 'object' ? raw : {}
  return { in: count(source.in), out: count(source.out), cacheRead: count(source.cacheRead), cacheWrite: count(source.cacheWrite) }
}

/** Persisted state normalization; anything unusable folds from an empty state. */
function normalizeState(raw) {
  const source = raw !== null && typeof raw === 'object' ? raw : {}
  const turns = {}
  const rawTurns = source.turns !== null && typeof source.turns === 'object' ? source.turns : {}
  for (const [key, value] of Object.entries(rawTurns)) {
    if (!/^\d+$/.test(key)) continue
    const parts = {}
    const rawParts = value?.parts !== null && typeof value?.parts === 'object' ? value.parts : {}
    for (const [part, buckets] of Object.entries(rawParts)) parts[part] = normalizeBuckets(buckets)
    turns[key] = {
      parts,
      time: count(value?.time),
      model: typeof value?.model === 'string' ? value.model : null,
      provider: typeof value?.provider === 'string' ? value.provider : null,
    }
  }
  const last = source.last !== null && typeof source.last === 'object'
    ? {
      turn: count(source.last.turn),
      step: count(source.last.step),
      part: typeof source.last.part === 'string' ? source.last.part : '',
      ...normalizeBuckets(source.last),
    }
    : null
  return {
    turns,
    last,
    lastTurn: typeof source.lastTurn === 'number' && Number.isFinite(source.lastTurn) ? source.lastTurn : null,
    model: typeof source.model === 'string' ? source.model : null,
    provider: typeof source.provider === 'string' ? source.provider : null,
  }
}

/** Usage sample carried by one durable Assistant settlement or attempt. */
function usageOf(event) {
  if (event.type === 'assistant/message' && event.data.usage !== undefined) return event.data.usage
  if (event.type !== 'assistant/message' && event.type !== 'assistant/attempt') return undefined
  const stream = event.data.stream
  if (!Array.isArray(stream)) return undefined
  for (let index = stream.length - 1; index >= 0; index -= 1) {
    const record = stream[index]
    if (record !== null && typeof record === 'object' && record.type === 'chunk'
      && record.chunk !== null && typeof record.chunk === 'object' && record.chunk.type === 'usage') {
      return record.chunk.usage
    }
  }
  return undefined
}

/** Accumulate one usage sample into its turn, bucketed by route and peak window. */
function foldUsage(state, turnNumber, step, eventTime, usage, config) {
  const provider = state.provider ?? 'unknown'
  const model = state.model ?? 'unknown'
  const speed = isPeak(eventTime, config) ? 'peak' : 'off'
  const part = `${provider}\u0000${model}\u0000${speed}`
  const previous = state.last !== null && state.last.turn === turnNumber && state.last.step === step
    ? state.last
    : null
  const current = state.turns[String(turnNumber)] ?? { parts: {}, time: 0, model: null, provider: null }
  const parts = { ...current.parts }
  if (previous !== null && previous.part !== '') {
    const prior = parts[previous.part]
    if (prior !== undefined) {
      parts[previous.part] = {
        in: Math.max(0, prior.in - previous.in),
        out: Math.max(0, prior.out - previous.out),
        cacheRead: Math.max(0, prior.cacheRead - previous.cacheRead),
        cacheWrite: Math.max(0, prior.cacheWrite - previous.cacheWrite),
      }
    }
  }
  const buckets = {
    in: count(usage.inputTokens),
    out: count(usage.outputTokens),
    cacheRead: count(usage.cacheReadTokens),
    cacheWrite: count(usage.cacheWriteTokens),
  }
  const existing = parts[part] ?? { in: 0, out: 0, cacheRead: 0, cacheWrite: 0 }
  parts[part] = {
    in: existing.in + buckets.in,
    out: existing.out + buckets.out,
    cacheRead: existing.cacheRead + buckets.cacheRead,
    cacheWrite: existing.cacheWrite + buckets.cacheWrite,
  }
  return {
    ...state,
    turns: {
      ...state.turns,
      [String(turnNumber)]: {
        parts,
        time: eventTime,
        model: state.model,
        provider: state.provider,
      },
    },
    last: { turn: turnNumber, step, part, ...buckets },
    lastTurn: turnNumber,
  }
}

/** The shared projection fold. */
function init() {
  return { turns: {}, last: null, lastTurn: null, model: null, provider: null }
}

function foldEvent(state, event, config) {
  switch (event.type) {
    case 'request/header': {
      const headerConfig = event.data.header?.config
      if (headerConfig === undefined || headerConfig === null) return state
      return { ...state, provider: headerConfig.provider ?? state.provider, model: headerConfig.model ?? state.model }
    }
    case 'request/context': {
      return {
        ...state,
        provider: event.data.provider ?? state.provider,
        model: event.data.model ?? state.model,
      }
    }
    case 'llm/retry-started': {
      if (state.last === null) return state
      if (state.last.turn !== event.data.turn || state.last.step !== event.data.step) return state
      return { ...state, last: null }
    }
    case 'assistant/attempt':
    case 'assistant/message': {
      const usage = usageOf(event)
      if (usage === undefined) return state
      return foldUsage(state, event.data.turn, event.data.step, event.time, usage, config)
    }
    default:
      return state
  }
}

/** Cost of one route bucket, given its model and peak window. */
function bucketsCost(buckets, model, speed, config) {
  const price = priceOf(model, config)
  const base = (buckets.cacheRead * price.cacheHit + (buckets.in + buckets.cacheWrite) * price.cacheMiss + buckets.out * price.output) / 1_000_000
  return base * (speed === 'peak' ? config.peakMultiplier : 1)
}

/** Every turn viewed with the current prices, plus totals and exactness. */
function collectTurns(state, config) {
  const turns = {}
  const tokens = { in: 0, out: 0, cacheRead: 0, cacheWrite: 0 }
  const dayCosts = new Map()
  const dayExact = new Map()
  const rawCosts = new Map()
  const rawExact = new Map()
  let totalCost = 0
  let allExact = true
  let turnCount = 0

  for (const [key, turn] of Object.entries(state.turns)) {
    let turnCost = 0
    let turnExact = true
    let partCount = 0
    const sums = { in: 0, out: 0, cacheRead: 0, cacheWrite: 0 }
    for (const [partKey, buckets] of Object.entries(turn.parts)) {
      const [provider, model, speed] = partKey.split('\u0000')
      turnCost += bucketsCost(buckets, model, speed, config)
      if (!isExactRoute(provider, model, turn.time, config)) turnExact = false
      for (const bucket of BUCKETS) sums[bucket] += buckets[bucket]
      partCount += 1
    }
    if (partCount === 0) turnExact = false
    turns[key] = {
      in: sums.in,
      out: sums.out,
      cacheRead: sums.cacheRead,
      cacheWrite: sums.cacheWrite,
      cost: round(turnCost, 8),
      sessionCost: 0,
      sessionExact: false,
      model: turn.model,
      exact: turnExact,
    }
    rawCosts.set(key, turnCost)
    rawExact.set(key, turnExact)
    totalCost += turnCost
    for (const bucket of BUCKETS) tokens[bucket] += sums[bucket]
    allExact = allExact && turnExact
    turnCount += 1
    if (turn.time > 0) {
      const dayKey = beijingClock(turn.time).dayKey
      dayCosts.set(dayKey, (dayCosts.get(dayKey) ?? 0) + turnCost)
      dayExact.set(dayKey, (dayExact.get(dayKey) ?? true) && turnExact)
    }
  }

  // "Session" in a turn footer means the running total up to and including
  // that turn, so consecutive turns show increasing totals instead of the
  // same overall figure. Turn numbers are numeric keys, not insertion order.
  let cumulativeCost = 0
  let cumulativeExact = true
  for (const key of Object.keys(turns).sort((left, right) => Number(left) - Number(right))) {
    cumulativeCost += rawCosts.get(key)
    cumulativeExact = cumulativeExact && rawExact.get(key)
    turns[key] = {
      ...turns[key],
      sessionCost: round(cumulativeCost, 8),
      sessionExact: cumulativeExact,
    }
  }

  return {
    turns,
    tokens,
    dayCosts,
    dayExact,
    totalCost,
    exact: turnCount > 0 && allExact,
  }
}

/** Per-turn wire view: what the reply footer renders. */
function pulseView(state, config) {
  const { turns, tokens, totalCost, exact } = collectTurns(state, config)
  return {
    currency: config.currency,
    totalCost: round(totalCost, 6),
    tokens,
    turns,
    model: state.model,
    provider: state.provider,
    lastTurn: state.lastTurn,
    exact,
  }
}

/** Per-day wire view: small enough to ride every Session summary. */
function totalsView(state, config) {
  const { tokens, dayCosts, dayExact, totalCost, exact } = collectTurns(state, config)
  const days = [...dayCosts.entries()]
    .map(([day, cost]) => [day, round(cost, 6)])
    .sort(([left], [right]) => (left < right ? 1 : left > right ? -1 : 0))
    .slice(0, config.summaryDays)
  return {
    currency: config.currency,
    totalCost: round(totalCost, 6),
    tokens,
    dayCosts: Object.fromEntries(days),
    exactDays: Object.fromEntries(days.map(([day]) => [day, dayExact.get(day) === true])),
    exact,
    model: state.model,
    lastTurn: state.lastTurn,
  }
}

/** Cheap view validation: the views are built here, so only shape is asserted. */
function viewSchema(shape) {
  return {
    parse(value) {
      if (value === null || typeof value !== 'object') throw new Error('spend projection: view must be an object')
      for (const key of shape) {
        if (!(key in value)) throw new Error(`spend projection: view is missing "${key}"`)
      }
      return value
    },
  }
}

/** One projection definition for the given key and view. */
function definition(key, summary, config, view, shape) {
  return {
    key,
    // v3: the 2027 holiday calendar changes the peak/off-peak bucket stored in
    // state, so older checkpoints must refold instead of keeping stale prices.
    stateVersion: 3,
    stateSchema: { parse: normalizeState },
    init,
    apply: (state, event) => foldEvent(state, event, config),
    wire: { viewSchema: viewSchema(shape), view: state => view(state, config), summary },
  }
}

/** Register both spend projections; both are effect-owned by this plugin. */
export const inject = ['sessionProjections']

export async function apply(ctx, rawConfig) {
  const config = resolveConfig(rawConfig)
  await ctx.sessionProjections.register(definition(
    'spendPulse', false, config, pulseView,
    ['currency', 'totalCost', 'tokens', 'turns', 'model', 'provider', 'lastTurn', 'exact'],
  ))
  await ctx.sessionProjections.register(definition(
    'spendTotals', true, config, totalsView,
    ['currency', 'totalCost', 'tokens', 'dayCosts', 'exactDays', 'exact', 'model', 'lastTurn'],
  ))
}

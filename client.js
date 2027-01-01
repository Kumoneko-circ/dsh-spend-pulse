/**
 * dsh-spend-pulse — Client half.
 *
 * Draws two seats over the Host projections:
 * - `sidebar.footer.action`: account balance and today's spend, above Settings.
 * - `conversation.chat.turnTail`: this turn's tokens and estimated cost, plus
 *   the session's cumulative cost through this turn.
 *
 * Balance comes from the existing DeepSeek account Remote (resolved lazily, so
 * the spend seats keep working without the account package); spend comes from
 * the `spendTotals` summary projection of every listed Session, so today's
 * total is derived from the Session logs rather than a plugin-owned ledger.
 */

window.__ModuleLoader__.load({
  id: 'dsh-spend-pulse',
  factory(require) {
    const React = require('react')
    const { useEffect, useRef, useState, useSyncExternalStore } = React
    const h = React.createElement

    const ZH = {
      'balance.label': '余额',
      'balance.today': '今日消耗',
      'balance.bonus': '赠金',
      'balance.signedOut': '未登录',
      'balance.unavailable': '不可用',
      'balance.loading': '读取中',
      'balance.refresh': '点击刷新余额；每轮结束后自动刷新',
      'balance.todayHint': '按 DeepSeek 列表价估算，仅统计已记录的会话',
      'balance.rail': '余额 {balance} · 今日 {today}',
      'row.spendTitle': '本会话累计估算消耗 {total}',
      'row.spendTitleToday': '本会话累计估算消耗 {total} · 今日 {today}',
      'turn.spend': '本轮消耗',
      'turn.input': '输入',
      'turn.cache': '缓存',
      'turn.output': '输出',
      'turn.session': '会话累计',
      'turn.estimate': '金额按 DeepSeek 列表价估算，仅供参考',
      'turn.official': '按 DeepSeek 官方价目（token 由 provider 上报，含峰谷与节假日）计算',
      'turn.sessionHint': '截至本轮为止的会话累计；金额按 DeepSeek 列表价估算，仅供参考',
      'turn.sessionHintOfficial': '截至本轮为止的会话累计；按 DeepSeek 官方价目（token 由 provider 上报，含峰谷与节假日）计算',
    }
    const EN = {
      'balance.label': 'Balance',
      'balance.today': 'Today',
      'balance.bonus': 'Bonus',
      'balance.signedOut': 'Signed out',
      'balance.unavailable': 'Unavailable',
      'balance.loading': 'Loading',
      'balance.refresh': 'Click to refresh; refreshes after each turn',
      'balance.todayHint': 'Estimated from DeepSeek list prices; listed Sessions only',
      'balance.rail': 'Balance {balance} · today {today}',
      'row.spendTitle': 'Estimated spend for this conversation: {total}',
      'row.spendTitleToday': 'Estimated spend for this conversation: {total} · today {today}',
      'turn.spend': 'Turn',
      'turn.input': 'In',
      'turn.cache': 'Cache',
      'turn.output': 'Out',
      'turn.session': 'Session',
      'turn.estimate': 'Estimated from DeepSeek list prices; not a bill',
      'turn.official': 'Computed from provider-reported tokens with DeepSeek official prices, peak windows and holidays',
      'turn.sessionHint': 'Session total through this turn; estimated from DeepSeek list prices, not a bill',
      'turn.sessionHintOfficial': 'Session total through this turn; computed from provider-reported tokens with DeepSeek official prices, peak windows and holidays',
    }

    // Geometry follows the host footer lane used by the other sidebar.footer.action seats:
    // 36px targets, 8px radius, 4px/2px margins.
    const SIDEBAR_CSS = `
.dsp-root{box-sizing:border-box;display:flex;flex:1 1 auto;flex-direction:column;min-width:0;margin:4px 2px}
.dsp-row{box-sizing:border-box;display:flex;align-items:baseline;justify-content:space-between;gap:8px;width:100%;min-width:0;min-height:36px;padding:3px 8px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;text-align:start;cursor:pointer}
.dsp-row:hover{background:var(--dsw-alias-bg-layer-1)}
.dsp-label{flex:none;font-size:12px;color:var(--dsw-alias-label-secondary)}
/* Theme brand-primary is the near-black neutral (#0f1115), not the accent blue; use the DeepSeek blue explicitly. */
.dsp-value{overflow:hidden;font-size:15px;font-weight:700;white-space:nowrap;text-overflow:ellipsis;font-variant-numeric:tabular-nums;color:#4176e6}
.dsp-value[data-phase="error"],.dsp-value[data-phase="unavailable"],.dsp-value[data-phase="signed-out"],.dsp-value[data-phase="loading"],.dsp-value[data-phase="idle"]{color:var(--dsw-alias-label-secondary);font-weight:400}
.dsp-sub{display:flex;justify-content:space-between;gap:8px;padding:1px 8px 3px;font-size:12px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.dsp-sub span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.dsp-sub-item{display:inline-flex;min-width:0;align-items:baseline;gap:4px}
.dsp-sub-value{color:#4176e6;font-weight:600}
.dsp-rail{box-sizing:border-box;display:flex;align-items:center;justify-content:center;width:36px;min-width:36px;height:36px;min-height:36px;margin:4px 2px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:14px;font-weight:700;cursor:pointer}
.dsp-rail:hover{background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary)}
.dsp-rail[data-phase="ready"]{color:#4176e6}
.dsp-row-spend{flex:none;font-size:12px;line-height:16px;color:#4176e6;font-weight:600;white-space:nowrap;font-variant-numeric:tabular-nums}
:where(body[data-ds-dark-theme]) .dsp-value,
:where(body[data-ds-dark-theme]) .dsp-sub-value,
:where(body[data-ds-dark-theme]) .dsp-rail[data-phase="ready"],
:where(body[data-ds-dark-theme]) .dsp-row-spend{color:#5686fe}
`
    const TURN_CSS = `
.dsp-turn{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 10px;font-size:13px;line-height:1.5;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.dsp-turn-spend{font-weight:700;color:#4176e6}
.dsp-turn-total{margin-inline-start:auto;color:#4176e6;font-weight:600}
:where(body[data-ds-dark-theme]) .dsp-turn-spend,
:where(body[data-ds-dark-theme]) .dsp-turn-total{color:#5686fe}
`

    /** Locale-independent Beijing date key, matching the Host projection's day buckets. */
    const dayFormatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    })
    function beijingDayKey(ms) {
      const parts = Object.fromEntries(dayFormatter.formatToParts(new Date(ms)).map(part => [part.type, part.value]))
      return `${parts.year}-${parts.month}-${parts.day}`
    }
    function todayKey() { return beijingDayKey(Date.now()) }

    /** Compact token count. */
    function formatTokens(value) {
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return '0'
      if (Math.round(value) < 1000) return String(Math.round(value))
      if (value < 1_000_000) return `${(value / 1000).toFixed(value < 10_000 ? 1 : 0)}k`
      return `${(value / 1_000_000).toFixed(2)}M`
    }

    /** Money for estimated costs: never hides a nonzero charge. */
    function formatCost(value, currency) {
      const symbol = typeof currency === 'string' && currency !== '' ? currency : '¥'
      if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
      if (value === 0) return `${symbol}0`
      if (value < 0.0001) return `${symbol}<0.0001`
      const [whole, fraction = ''] = (value < 1 ? value.toFixed(4) : value.toFixed(2)).split('.')
      let trimmed = fraction.replace(/0+$/, '')
      if (trimmed.length < 2) trimmed = trimmed.padEnd(2, '0')
      return `${symbol}${whole}.${trimmed}`
    }

    /** Sum per-turn view entries through one turn, for a view without Host prefix fields. */
    function prefixThrough(view, turnNumber) {
      const turns = view?.turns
      if (turns === null || typeof turns !== 'object' || typeof turnNumber !== 'number') return null
      let cost = 0
      let exact = true
      let found = false
      for (const [key, entry] of Object.entries(turns)) {
        if (!/^\d+$/.test(key) || Number(key) > turnNumber) continue
        if (typeof entry?.cost !== 'number' || !Number.isFinite(entry.cost)) return null
        cost += entry.cost
        if (entry.exact !== true) exact = false
        found = true
      }
      return found ? { cost, exact } : null
    }

    /** Wallet amount for a real account balance string. */
    function formatWallet(wallet) {
      if (wallet === null || typeof wallet !== 'object') return '—'
      const symbol = wallet.currency === 'USD' ? '$' : wallet.currency === 'CNY' ? '¥' : ''
      const amount = Number(wallet.balance)
      if (!Number.isFinite(amount)) return `${symbol}${String(wallet.balance ?? '—')}`
      return `${symbol}${amount.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    }

    /** Prefer the CNY wallet when the account reports several currencies. */
    function mainWallet(wallets) {
      return wallets.find(wallet => wallet?.currency === 'CNY') ?? wallets[0]
    }

    /** Build one identity-stable snapshot store. */
    function createStore(initial) {
      let snapshot = initial
      const listeners = new Set()
      return {
        getSnapshot: () => snapshot,
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        set(next) {
          if (Object.is(next, snapshot)) return
          snapshot = next
          for (const listener of listeners) listener()
        },
      }
    }

    /** Today's cost across the listed Sessions, and whether every contributing turn is official-exact. */
    function todaySummary(projections, summaries, dayKey) {
      if (projections === null || typeof projections !== 'object') return { cost: 0, exact: false, ready: false }
      const ids = Object.keys(projections)
      if (ids.length === 0) return { cost: 0, exact: false, ready: false }
      let cost = 0
      let exact = true
      let ready = false
      for (const sessionId of ids) {
        const totals = projections[sessionId]?.values?.spendTotals
        if (totals === undefined) {
          // A Session active today without the projection makes today's total unknown;
          // an older Session without it had no activity today and contributes 0.
          const updatedAt = summaries?.[sessionId]?.updatedAt
          if (typeof updatedAt !== 'number' || beijingDayKey(updatedAt) === dayKey) exact = false
          continue
        }
        ready = true
        const value = totals.dayCosts?.[dayKey]
        if (typeof value === 'number' && Number.isFinite(value)) {
          cost += value
          if (totals.exactDays?.[dayKey] !== true) exact = false
        }
      }
      return { cost: Math.round(cost * 1e6) / 1e6, exact: exact && ready, ready }
    }

    /** The cost currency the Host projection reports, if any. */
    function projectionCurrency(projections) {
      if (projections === null || typeof projections !== 'object') return '¥'
      for (const sessionId of Object.keys(projections)) {
        const currency = projections[sessionId]?.values?.spendTotals?.currency
        if (typeof currency === 'string' && currency !== '') return currency
      }
      return '¥'
    }

    /** The plain-text balance label shared by the wide row and the rail tooltip. */
    function balanceText(balance, t) {
      if (balance.wallets.length > 0 && balance.phase !== 'signed-out') return formatWallet(mainWallet(balance.wallets))
      if (balance.phase === 'loading' || balance.phase === 'idle') return t('balance.loading')
      if (balance.phase === 'signed-out') return t('balance.signedOut')
      if (balance.phase === 'ready') return '—'
      return t('balance.unavailable')
    }

    /** The Client build version the account Remote sends as identity, when present. */
    function clientVersion() {
      try {
        if (typeof process !== 'undefined' && process?.env?.DSH_CLIENT_VERSION) return process.env.DSH_CLIENT_VERSION
      } catch (_unavailable) {
        // A browser without a process shim reports no version; a placeholder is fine for identity headers.
      }
      return '0.0.0'
    }

    return {
      inject: ['slots', 'locale', 'remote'],
      apply(ctx) {
        ctx.effect(
          () => ctx.locale.register('spendPulse', { zh: ZH, en: EN }),
          'spend-pulse: dictionaries',
        )

        /** @type {{ promise: Promise<void> } | null} */
        let inflight = null
        let retryAt = 0
        const store = createStore({ phase: 'idle', wallets: [], bonus: [], at: 0, error: null })
        // The account namespace is a traced service: resolve it lazily so the spend
        // seats keep working in profiles without the account package.
        const accountApi = () => {
          try {
            const service = ctx.get('remote:account') ?? ctx.remote?.account
            const getBalance = service?.getBalance
            return typeof getBalance === 'function' ? getBalance.bind(service) : null
          } catch (_unavailable) {
            return null
          }
        }
        const metadata = () => ({
          version: clientVersion(),
          locale: ctx.locale.getSnapshot().active,
          timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
        })

        /** Read the account balance unless a read is running or a recent failure says to wait. */
        const refresh = (force = false) => {
          const getBalance = accountApi()
          if (getBalance === null) {
            store.set({ phase: 'unavailable', wallets: [], bonus: [], at: Date.now(), error: null })
            return Promise.resolve()
          }
          if (inflight !== null) return inflight.promise
          const current = store.getSnapshot()
          if (Date.now() < retryAt) return Promise.resolve()
          if (!force && current.phase === 'ready' && Date.now() - current.at < 10_000) return Promise.resolve()
          const promise = (async () => {
            try {
              const result = await getBalance(metadata())
              if (!result || result.ok !== true) throw new Error('account read refused')
              const value = result.value
              if (value === null || value === undefined) {
                retryAt = Date.now() + 5 * 60_000
                store.set({ ...store.getSnapshot(), phase: 'signed-out', at: Date.now(), error: null })
                return
              }
              if (value.status !== 'ready') {
                retryAt = Date.now() + 60_000
                store.set({ ...store.getSnapshot(), phase: 'error', at: Date.now(), error: 'balance read failed' })
                return
              }
              store.set({
                phase: 'ready',
                wallets: value.value ?? [],
                bonus: value.bonusWallets ?? [],
                at: Date.now(),
                error: null,
              })
            } catch (error) {
              retryAt = Date.now() + 60_000
              store.set({
                ...store.getSnapshot(),
                phase: 'error',
                at: Date.now(),
                error: String(error?.message ?? error),
              })
            } finally {
              inflight = null
            }
          })()
          inflight = { promise }
          return promise
        }

        ctx.effect(() => {
          const timer = setInterval(() => { if (!document.hidden) void refresh() }, 60_000)
          const onFocus = () => { void refresh() }
          const onVisibility = () => { if (!document.hidden) void refresh() }
          window.addEventListener('focus', onFocus)
          document.addEventListener('visibilitychange', onVisibility)
          return () => {
            clearInterval(timer)
            window.removeEventListener('focus', onFocus)
            document.removeEventListener('visibilitychange', onVisibility)
          }
        }, 'spend-pulse: balance refresh loop')

        // One stylesheet for both seats, owned by this plugin's effect.
        ctx.effect(() => {
          const element = document.createElement('style')
          element.dataset.spendPulse = ''
          element.textContent = SIDEBAR_CSS + TURN_CSS
          document.head.appendChild(element)
          return () => { element.remove() }
        }, 'spend-pulse: stylesheet')

        function SidebarBalance({ wide, t, useSessions }) {
          const balance = useSyncExternalStore(store.subscribe, store.getSnapshot)
          const projections = useSessions(state => state?.projectionsBySession)
          const summaries = useSessions(state => state?.byId)
          const [dayKey, setDayKey] = useState(todayKey)
          const lastAutoRefresh = useRef(0)
          useEffect(() => { void refresh() }, [])
          // Keep "today" current when the app stays open across Beijing midnight.
          useEffect(() => {
            const timer = setInterval(() => {
              const next = todayKey()
              setDayKey(current => (next === current ? current : next))
            }, 60_000)
            return () => { clearInterval(timer) }
          }, [])
          const today = todaySummary(projections, summaries, dayKey)
          const currency = projectionCurrency(projections)
          useEffect(() => {
            if (today.cost <= 0) return
            const now = Date.now()
            if (now - lastAutoRefresh.current < 8_000) return
            lastAutoRefresh.current = now
            void refresh(true)
          }, [today.cost])

          const text = balanceText(balance, t)
          const todayText = today.ready ? `${today.exact ? '' : '≈'}${formatCost(today.cost, currency)}` : '—'
          const railLabel = t('balance.rail', { balance: text, today: todayText })
          const rowTitle = balance.error === null ? t('balance.refresh') : `${t('balance.refresh')} · ${balance.error}`
          if (!wide) {
            return h('button', {
              type: 'button',
              className: 'dsp-rail',
              'data-phase': balance.phase,
              'aria-label': railLabel,
              'aria-busy': balance.phase === 'loading' ? true : undefined,
              title: railLabel,
              onClick: () => { void refresh(true) },
            }, h('span', null, '¥'))
          }
          return h('div', { className: 'dsp-root' },
            h('button', {
              type: 'button',
              className: 'dsp-row',
              'aria-busy': balance.phase === 'loading' ? true : undefined,
              title: rowTitle,
              onClick: () => { void refresh(true) },
            },
            h('span', { className: 'dsp-label' }, t('balance.label')),
            h('span', { className: 'dsp-value', 'data-phase': balance.phase }, text)),
            h('div', { className: 'dsp-sub' },
              h('span', { className: 'dsp-sub-item', title: t('balance.todayHint') },
                h('span', { className: 'dsp-sub-label' }, t('balance.today')),
                h('span', { className: 'dsp-sub-value' }, todayText)),
              balance.bonus.length > 0
                ? h('span', null, `${t('balance.bonus')} ${balance.bonus.map(wallet => formatWallet(wallet)).join(' + ')}`)
                : null))
        }

        function TurnSpend({ turn, t, useProjection }) {
          const turnNumber = typeof turn === 'number' ? turn : turn?.turn
          const view = useProjection('spendPulse')
          const entry = turnNumber === undefined ? undefined : view?.turns?.[String(turnNumber)]
          if (entry === undefined) return null
          const exact = entry.exact === true
          // The footer's "Session" figure is the running total through this
          // turn, never the conversation's final total. Older Host views have
          // no prefix fields, so derive the same prefix from their turns.
          const prefix = typeof entry.sessionCost === 'number' ? null : prefixThrough(view, turnNumber)
          const sessionCost = typeof entry.sessionCost === 'number' ? entry.sessionCost : prefix?.cost
          const sessionExact = typeof entry.sessionExact === 'boolean' ? entry.sessionExact : prefix?.exact === true
          return h('div', { className: 'dsp-turn' },
            h('span', { className: 'dsp-turn-spend', title: exact ? t('turn.official') : t('turn.estimate') },
              `${t('turn.spend')} ${exact ? '' : '≈'}${formatCost(entry.cost, view.currency)}`),
            h('span', { title: exact ? t('turn.official') : t('turn.estimate') },
              `${t('turn.input')} ${formatTokens(entry.in)} · ${t('turn.cache')} ${formatTokens(entry.cacheRead)} · ${t('turn.output')} ${formatTokens(entry.out)}`),
            typeof sessionCost === 'number'
              ? h('span', {
                className: 'dsp-turn-total',
                title: sessionExact ? t('turn.sessionHintOfficial') : t('turn.sessionHint'),
              }, `${t('turn.session')} ${sessionExact ? '' : '≈'}${formatCost(sessionCost, view.currency)}`)
              : null)
        }

        function SessionSpend({ sessionId, t, useSessions }) {
          const totals = useSessions(state => state?.projectionsBySession?.[sessionId]?.values?.spendTotals)
          const currency = typeof totals?.currency === 'string' ? totals.currency : '¥'
          if (!(totals !== undefined && totals.totalCost > 0)) return null
          const exact = totals.exact === true
          const total = `${exact ? '' : '≈'}${formatCost(totals.totalCost, currency)}`
          const todayValue = totals?.dayCosts?.[todayKey()]
          const title = todayValue > 0
            ? t('row.spendTitleToday', { total, today: `≈${formatCost(todayValue, currency)}` })
            : t('row.spendTitle', { total })
          return h('span', { className: 'dsp-row-spend', title }, total)
        }

        ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action',
          id: 'spend-pulse-balance',
          order: 20,
          locale: 'spendPulse',
        }, SidebarBalance))

        ctx.slots.inject('conversation.chat.turnTail', () => ctx.slots.register({
          name: 'conversation.chat.turnTail',
          id: 'spend-pulse-turn',
          order: 10,
          locale: 'spendPulse',
        }, TurnSpend))

        ctx.slots.inject('sidebar.session.row.trailing', () => ctx.slots.register({
          name: 'sidebar.session.row.trailing',
          id: 'spend-pulse-row',
          order: 10,
          locale: 'spendPulse',
        }, SessionSpend))
      },
    }
  },
})

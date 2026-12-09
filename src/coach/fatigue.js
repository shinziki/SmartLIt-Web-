/**
 * Fatigue estimate (decision support, NOT a medical diagnosis).
 * Same formulas as Mobile/lib/fatigue.ts — keep the two in step.
 *
 *   Training load accumulation   ACWR (7-day vs 28-day load)                       30 pts
 *   Reduced movement intensity   metres + jumps per minute, last 3 vs baseline     20 pts
 *   Declining acceleration       accelerations + sprints per minute, same           20 pts
 *   Heart-rate trend             HR recovery after drills falling / avg HR rising  15 pts
 *   Recovery intervals           rest days in the last week, hours since last      15 pts
 *
 * Indicators without data are left out and the score is scaled to the rest; `components`
 * still lists all five, with points null and the reason for ones without data.
 *
 * Movement intensity, accelerations and heart-rate trend compare the 3 most recent
 * *comparable* sessions (at least 5 minutes, with some distance or jumps) with the
 * comparable sessions before them in the last 28 days.
 *
 * A "day" is a calendar day in Asia/Manila (UTC+8, no daylight saving), whatever time zone
 * the browser is set to — same as Mobile/lib/workload.ts.
 */

const DAY = 86400000
const RECENT = 3
const BASELINE_DAYS = 28
const RECOVERY_DAYS = 7
/** Sessions shorter than this aren't compared for intensity, accelerations or heart rate. */
export const MIN_COMPARE_SECONDS = 5 * 60

/** The time zone that defines a calendar day for training load. */
export const APP_TIME_ZONE = 'Asia/Manila'
/** Asia/Manila is UTC+8 all year (no daylight saving), so a fixed offset is exact. */
const MANILA_OFFSET_MS = 8 * 3600000
/** Whole days since 1970-01-01 in Asia/Manila; consecutive calendar days differ by 1. */
export const manilaDayNumber = (t) => Math.floor((t + MANILA_OFFSET_MS) / DAY)
/** Calendar days between `t` and `now` in Asia/Manila (0 = same day, 1 = yesterday). */
export const manilaDaysAgo = (t, now = Date.now()) => manilaDayNumber(now) - manilaDayNumber(t)

/** Long enough and recorded some movement, so it can be compared with the athlete's usual. */
export const isComparableSession = (r) => (r.totalSeconds || 0) >= MIN_COMPARE_SECONDS && ((r.meters || 0) > 0 || (r.jumps || 0) > 0)

/** The five indicators, in display order. */
export const FATIGUE_COMPONENTS = [
  { key: 'load', label: 'Training load', max: 30 },
  { key: 'intensity', label: 'Movement intensity', max: 20 },
  { key: 'acceleration', label: 'Accelerations', max: 20 },
  { key: 'heartRate', label: 'Heart-rate trend', max: 15 },
  { key: 'recovery', label: 'Recovery time', max: 15 },
]

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
const valid = (xs) => xs.filter((v) => v != null && Number.isFinite(v))
function changePct(recent, baseline) {
  const r = mean(valid(recent))
  const b = mean(valid(baseline))
  if (r == null || b == null || b <= 0) return null
  return ((r - b) / b) * 100
}
const perMin = (count, secs) => (count == null || secs < 60 ? null : count / (secs / 60))

export const FATIGUE_LEVELS = {
  low: { label: 'Low', color: '#10b981', badge: 'green' },
  moderate: { label: 'Moderate', color: '#f59e0b', badge: 'amber' },
  high: { label: 'High', color: '#ef4444', badge: 'red' },
  nodata: { label: 'No data', color: '#9ca3af', badge: 'gray' },
}

export const fatigueLevelOf = (score) => (score == null ? 'nodata' : score >= 60 ? 'high' : score >= 35 ? 'moderate' : 'low')

/** Average heart-rate recovery across a session's drills (bpm), or null. */
export function hrRecoveryOf(drills) {
  const xs = (Array.isArray(drills) ? drills : []).map((d) => Number(d?.hrRecoveryDrop) || 0).filter((v) => v > 0)
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null
}

/**
 * Acute and chronic load over calendar days (Asia/Manila): the acute window is today plus
 * the acuteDays − 1 before it, the chronic window today plus the chronicDays − 1 before.
 * acuteLoad / chronicLoad are daily averages (AU/day), as in Mobile/lib/workload.ts.
 */
export function loadWindowsOf(rows, now = Date.now(), acuteDays = 7, chronicDays = 28) {
  let acuteTotal = 0, chronicTotal = 0
  for (const r of rows) {
    if (isNaN(r.t) || r.t > now) continue
    const ago = manilaDaysAgo(r.t, now)
    if (ago < acuteDays) acuteTotal += r.load || 0
    if (ago < chronicDays) chronicTotal += r.load || 0
  }
  return { acuteTotal, chronicTotal, acuteLoad: acuteTotal / acuteDays, chronicLoad: chronicTotal / chronicDays }
}

/**
 * ACWR with daily averages: (acute total / acuteDays) ÷ (chronic total / chronicDays).
 * null until chronicDays (28) have passed since the first session — same rule as
 * Mobile/lib/workload.ts, so web and mobile show the same numbers.
 */
export function acwrOf(rows, now = Date.now(), acuteDays = 7, chronicDays = 28) {
  if (historyDaysOf(rows, now) < chronicDays) return null
  const { acuteLoad, chronicLoad } = loadWindowsOf(rows, now, acuteDays, chronicDays)
  return chronicLoad > 0 ? acuteLoad / chronicLoad : null
}

/** Days of history at `now`, counting the first session's day as day 1 (0 = none). */
export function historyDaysOf(rows, now = Date.now()) {
  const ts = rows.map((r) => r.t).filter((t) => !isNaN(t) && t <= now)
  if (!ts.length) return 0
  return manilaDaysAgo(Math.min(...ts), now) + 1
}

/** Shapes a tbl_session_metrics row for the fatigue estimate. */
export const toFatigueRow = (m) => ({
  t: new Date(m.completed_at || m.created_at).getTime(),
  load: +m.player_load_au || 0,
  totalSeconds: +m.total_seconds || 0,
  meters: +m.meters || 0,
  jumps: +m.jumps || 0,
  avgHeartRate: +m.avg_heart_rate || null,
  sprints: m.sprints ?? null,
  accelerations: m.accelerations ?? null,
  hrRecovery: hrRecoveryOf(m.drill_breakdown),
})

/** acwr: pass the ACWR the page already shows so both agree (default: computed here). */
export function computeFatigue(rowsIn, now = Date.now(), acwr = undefined) {
  const rows = rowsIn.filter((r) => !isNaN(r.t) && r.t <= now).sort((a, b) => b.t - a.t)
  const none = (recommendation, factors = [], missing = {}) => ({
    score: null, level: 'nodata', ...FATIGUE_LEVELS.nodata, factors, components: componentsOf(factors, missing), recommendation,
  })
  if (!rows.length) return none('Record a session to get a fatigue estimate.')

  const factors = []
  const missing = {}
  const a = acwr !== undefined ? acwr : acwrOf(rows, now)
  if (a != null) {
    factors.push({
      key: 'load', label: 'Training load', max: 30,
      points: a > 1.5 ? 30 : a > 1.3 ? 18 : a < 0.8 ? 0 : a > 1.15 ? 8 : 0,
      detail: `ACWR ${a.toFixed(2)}${a > 1.5 ? ' (well above usual)' : a > 1.3 ? ' (above usual)' : ''}`,
    })
  } else {
    missing.load = `Needs 28 days of history (day ${Math.min(historyDaysOf(rows, now), 28)}/28)`
  }

  // Recent comparable sessions vs the comparable sessions before them (last 28 calendar days)
  const comparable = rows.filter(isComparableSession)
  const recent = comparable.slice(0, RECENT)
  const baseline = comparable.slice(RECENT).filter((r) => manilaDaysAgo(r.t, now) < BASELINE_DAYS)
  if (baseline.length < 2) {
    const why = `Needs ${RECENT + 2} sessions of 5+ min with movement in 28 days (has ${recent.length + baseline.length})`
    missing.intensity = why
    missing.acceleration = why
    missing.heartRate = why
  } else {
    const intensity = (r) => (r.totalSeconds >= 60 ? (r.meters + (r.jumps || 0) * 10) / (r.totalSeconds / 60) : null)
    const dI = changePct(recent.map(intensity), baseline.map(intensity))
    if (dI != null) {
      const drop = -dI
      factors.push({ key: 'intensity', label: 'Movement intensity', max: 20,
        points: drop >= 25 ? 20 : drop >= 15 ? 14 : drop >= 8 ? 7 : 0,
        detail: drop >= 8 ? `Down ${Math.round(drop)}% vs usual` : 'In the usual range' })
    } else missing.intensity = 'No movement data'
    const accel = (r) => (r.accelerations == null && r.sprints == null ? null : perMin((r.accelerations ?? 0) + (r.sprints ?? 0), r.totalSeconds))
    const dA = changePct(recent.map(accel), baseline.map(accel))
    if (dA != null) {
      const drop = -dA
      factors.push({ key: 'acceleration', label: 'Accelerations', max: 20,
        points: drop >= 30 ? 20 : drop >= 18 ? 13 : drop >= 10 ? 6 : 0,
        detail: drop >= 10 ? `Down ${Math.round(drop)}% vs usual` : 'In the usual range' })
    } else missing.acceleration = 'No acceleration or sprint data'
    const dRec = changePct(recent.map((r) => r.hrRecovery), baseline.map((r) => r.hrRecovery))
    const hrOf = (r) => (r.avgHeartRate && r.avgHeartRate > 30 ? r.avgHeartRate : null)
    const dHr = changePct(recent.map(hrOf), baseline.map(hrOf))
    if (dRec != null || dHr != null) {
      const recDrop = dRec != null ? -dRec : 0
      const hrUp = dHr ?? 0
      let points = recDrop >= 30 ? 10 : recDrop >= 15 ? 6 : 0
      points += hrUp >= 8 ? 5 : hrUp >= 4 ? 3 : 0
      const parts = []
      if (recDrop >= 15) parts.push(`HR recovery down ${Math.round(recDrop)}%`)
      if (hrUp >= 4) parts.push(`avg HR up ${Math.round(hrUp)}%`)
      factors.push({ key: 'heartRate', label: 'Heart-rate trend', max: 15, points: Math.min(15, points), detail: parts.join(', ') || 'In the usual range' })
    } else missing.heartRate = 'No heart-rate data'
  }

  // Rest days in the last 7 calendar days (today + 6 before, same window as acute load)
  const trained = new Set(rows.filter((r) => manilaDaysAgo(r.t, now) < RECOVERY_DAYS).map((r) => manilaDayNumber(r.t)))
  const restDays = RECOVERY_DAYS - trained.size
  const hours = (now - rows[0].t) / 3600000
  if (trained.size > 0) {
    let points = restDays === 0 ? 10 : restDays === 1 ? 6 : 0
    points += hours < 12 ? 5 : hours < 24 ? 2 : 0
    factors.push({ key: 'recovery', label: 'Recovery time', max: 15, points: Math.min(15, points),
      detail: `${restDays} rest day${restDays === 1 ? '' : 's'} this week · last session ${hours < 24 ? `${Math.round(hours)} h` : `${Math.round(hours / 24)} d`} ago` })
  } else missing.recovery = 'No sessions in the last 7 days'

  const maxPts = factors.reduce((s, f) => s + f.max, 0)
  if (maxPts < 30) return none('Keep recording sessions: the estimate needs a few weeks of data.', factors, missing)
  const score = Math.round((factors.reduce((s, f) => s + f.points, 0) / maxPts) * 100)
  const level = fatigueLevelOf(score)
  return { score, level, ...FATIGUE_LEVELS[level], factors, components: componentsOf(factors, missing), recommendation: recommendationFor(level, factors) }
}

/** All five indicators in display order; ones without data get points null and a reason. */
function componentsOf(factors, missing) {
  return FATIGUE_COMPONENTS.map((c) => {
    const f = factors.find((x) => x.key === c.key)
    return f ? { ...c, points: f.points, detail: f.detail } : { ...c, points: null, detail: missing[c.key] || 'No data' }
  })
}

/** Rule-based training recommendation (the coach decides). */
export function recommendationFor(level, factors) {
  const top = [...factors].sort((a, b) => b.points / b.max - a.points / a.max)[0]
  if (level === 'high') {
    if (top?.key === 'load') return 'Recovery may be needed: reduce volume 20–30% or add a rest day.'
    if (top?.key === 'recovery') return 'Recovery may be needed: schedule a rest or light day.'
    return 'Recovery may be needed: keep the next session light and short.'
  }
  if (level === 'moderate') {
    if (top?.key === 'intensity' || top?.key === 'acceleration') return 'Output is dropping: monitor and limit high-intensity drills.'
    return 'Monitor closely: avoid big increases in load this week.'
  }
  if (level === 'low') return 'Normal training can continue.'
  return 'Record a session to get a fatigue estimate.'
}

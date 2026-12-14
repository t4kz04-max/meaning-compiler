import type { Project, Inquiry, Scope, Branch, Dataset, Column, Metric, Plan } from './Project'
import { add, zero, q, dec, mul, div, sub, sum, sign, cmp, canonical } from './math'
import { unique } from './schema'
import { reference } from './reference'
export type State = 'T' | 'U' | 'F'
export const and = (states: State[]): State =>
  states.includes('F') ? 'F' : states.includes('U') ? 'U' : 'T'
export const or = (states: State[], cut = false): State =>
  states.includes('T') ? 'T' : cut || !states.length || states.includes('U') ? 'U' : 'F'
export const kind = (i: Inquiry) => (i.kind === 'comparison' ? i.comparisonKind : i.kind)
export const method = (i: Inquiry): Branch['method'] =>
  kind(i) === 'total' ? 'total' : kind(i) === 'group_mean' ? 'mean_of_group_rates' : 'ratio_of_sums'
type Row = Dataset['rows'][number]
type Issue = {
  ruleId: string
  state: State
  code: string
  actual: unknown
  expected: unknown
  refs: string[]
  scope: string
}
export const identical = (x: unknown, y: unknown) => canonical(x) === canonical(y)
const byId = <T extends { id: string }>(a: T[], id: string | null) => a.find((v) => v.id === id)
function evaluate(p: Project, b: Branch, s: Scope) {
  const i = p.inquiry,
    issues: Issue[] = [],
    refs: string[] = []
  let draft: string | null = null,
    expected: string | null = null
  const result = () => ({ issues, draft, expected, refs, state: and(issues.map((x) => x.state)) })
  function fail(
    ruleId: string,
    code: string,
    actual: unknown = null,
    wanted: unknown = null,
    rows: string[] = [],
  ) {
    if (issues.length > 100 && issues.some((x) => x.code === code && x.ruleId === ruleId)) return
    issues.push({
      ruleId,
      code,
      state: code.startsWith('U') ? 'U' : 'F',
      actual,
      expected: wanted,
      refs: rows,
      scope: b.dataset,
    })
  }
  function check(rule: string, x: unknown, y: unknown, code: string) {
    if (!x || !y || (typeof x === 'string' && !x.trim()) || (typeof y === 'string' && !y.trim()))
      fail(rule, 'U_META', x, y)
    else if (!identical(x, y)) fail(rule, code, x, y)
  }
  const d = byId(p.datasets, b.dataset),
    n = d && byId(d.columns, b.numeratorColumn)
  if (!d || !n) {
    fail('R01', 'E_REF')
    return result()
  }
  const rel = byId(p.relations, b.relation),
    child = rel && byId(p.datasets, rel.childDataset)
  const e = byId(d.columns, b.denominatorColumn) ? d : child
  const den = e && byId(e.columns, b.denominatorColumn)
  if (b.denominatorColumn && !den) fail('R01', 'E_REF')
  if (b.method !== method(i) || !!den !== (b.method !== 'total'))
    fail('R08', 'E_WEIGHT', b.method, method(i))
  if (kind(i) === 'group_mean') {
    check('R08', d.grain, i.grouping, 'E_WEIGHT')
    if (d.key.length > 1 && s.geo.ids.length > 1) fail('R08', 'U_UNSUPPORTED')
  }
  const wanted = new Set(s.geo.ids)
  if (!wanted.size || !unique(s.geo.ids)) fail('R05', 'U_META')
  function scope(a: Scope, table: boolean) {
    for (const k of ['kind', 'start', 'end', 'definition'] as const)
      check(
        'R04',
        a.time[k] === 'unknown' ? null : a.time[k],
        s.time[k] === 'unknown' ? null : s.time[k],
        'E_TIME',
      )
    if (
      a.time.start &&
      a.time.end &&
      (a.time.start > a.time.end || (a.time.kind === 'instant' && a.time.start !== a.time.end))
    )
      fail('R04', 'E_TIME')
    check('R05', a.geo.level, s.geo.level, 'E_SCOPE')
    check('R05', a.geo.boundaryVersion, s.geo.boundaryVersion, 'E_BOUNDARY')
    const ids = new Set(a.geo.ids)
    if (!ids.size || !wanted.size) fail('R05', 'U_META')
    else if (s.geo.ids.some((id) => !ids.has(id)) || (!table && a.geo.ids.length !== wanted.size))
      fail('R05', 'E_SCOPE', a.geo.ids, s.geo.ids)
  }
  scope(b.scope, false)
  function scan(t: Dataset) {
    scope(t.scope, true)
    if (t.source.status !== 'confirmed' || (t.source.kind !== 'synthetic' && !t.source.license?.trim()))
      fail('R01', 'U_SOURCE', t.source.title)
    if (
      !t.grain ||
      !t.key.length ||
      !t.geoColumn ||
      [...t.key, t.geoColumn!].some((k) => byId(t.columns, k)?.status !== 'confirmed')
    )
      fail('R07', 'U_META')
    if (
      t.geoColumn &&
      t.key.length === 1 &&
      t.key[0] === t.geoColumn &&
      t.grain &&
      t.scope.geo.level &&
      t.grain !== t.scope.geo.level
    )
      fail('R07', 'U_META')
    if (t.partition.disjoint === 'no') fail('R08', 'E_OVERLAP')
    if (
      t.partition.disjoint === 'unknown' ||
      t.partition.coverage !== 'complete' ||
      !t.partition.evidence?.trim()
    )
      fail('R09', 'U_COVERAGE')
    const allAreas = new Set(t.scope.geo.ids)
    const keys = new Map<string, string>(),
      seen = new Set<string>(),
      rows: Row[] = []
    for (const row of t.rows) {
      const area = row.values[t.geoColumn!]
      const vals = t.key.map((k) => row.values[k])
      if (t.geoColumn && area && allAreas.size && !allAreas.has(area))
        fail('R05', 'E_SCOPE', area, null, [row.id])
      if ((t.geoColumn && !area?.trim()) || vals.some((v) => !v?.trim()))
        fail('R07', 'E_KEY', vals, null, [row.id])
      const id = JSON.stringify(vals)
      if (t.key.length && keys.has(id))
        fail('R07', 'E_KEY_DUPLICATE', vals, null, [keys.get(id)!, row.id])
      keys.set(id, row.id)
      if (area && wanted.has(area)) {
        rows.push(row)
        seen.add(area)
      }
    }
    if (!rows.length || seen.size !== wanted.size) fail('R09', 'U_COVERAGE', seen.size, wanted.size)
    return rows
  }
  const rows = scan(d)
  function metric(c: Column, m: Metric | null) {
    if (c.datatype !== 'decimal' || c.role !== 'measure') fail('R01', 'E_REF', c.id)
    if (c.status !== 'confirmed' || !c.evidence?.trim() || !m) {
      fail('R01', 'U_META', c.id)
      return q(1)
    }
    check('R02', c.measure, m.measure, 'E_MEASURE')
    check('R02', c.definitionRevision, m.definitionRevision, 'E_MEASURE')
    check('R03', c.population, m.population, 'E_POPULATION')
    if (c.additivity !== 'additive') fail('R08', c.additivity === 'unknown' ? 'U_META' : 'E_WEIGHT')
    if (c.unit === 'g' && m.unit === 'kg') return q(1, 1000)
    if (c.unit === 'kg' && m.unit === 'g') return q(1000)
    check('R06', c.unit, m.unit, 'E_UNIT')
    return q(1)
  }
  const aFactor = metric(n, i.numerator),
    bFactor = den ? metric(den, i.denominator) : q(1)
  if (den) {
    if (n.status === 'confirmed' && den.status === 'confirmed')
      check('R03', n.subsetOf, den.population, 'E_POPULATION')
    check('R06', i.numerator.unit, i.denominator?.unit, 'E_UNIT')
    if (d === e && n.id === den.id) fail('R03', 'E_POPULATION')
  } else if (kind(i) !== 'total') fail('R03', i.denominator ? 'E_REF' : 'U_META')
  let pairs: [Row, Row][] = rows.map((r) => [r, r])
  if (b.joinMode !== 'none') {
    if (
      !child ||
      !rel ||
      child === d ||
      rel.parentDataset !== d.id ||
      !rel.parentKeys.length ||
      rel.parentKeys.length !== rel.childKeys.length
    ) {
      fail('R07', 'E_REF')
      return result()
    }
    if (rel.status !== 'confirmed' || !rel.evidence || rel.cardinality === 'unknown')
      fail('R07', 'U_META')
    if (e === child && den && (child.grain !== d.grain || rel.cardinality !== 'one_to_one'))
      fail('R07', 'E_SCOPE')
    const key = (r: Row, ks: string[]) => {
      const vs = ks.map((k) => r.values[k])
      if (vs.some((v) => !v?.trim())) fail('R07', 'E_KEY', vs, null, [r.id])
      return JSON.stringify(vs)
    }
    const index = new Map<string, Row[]>()
    const filter = new Set(b.childFilterKeys)
    const childIds = new Set(child.rows.map((row) => row.id))
    if (b.childFilterKeys.some((id) => !childIds.has(id))) fail('R07', 'E_REF')
    for (const r of scan(child)) {
      const k = key(r, rel.childKeys)
      if (!index.has(k)) index.set(k, [])
      index.get(k)!.push(r)
    }
    pairs = []
    const used = new Set<string>()
    for (const r of rows) {
      const k = key(r, rel.parentKeys)
      if (used.has(k)) {
        fail('R07', 'E_KEY_DUPLICATE', k, null, [r.id])
        continue
      }
      used.add(k)
      const hits = index.get(k) || []
      if (!hits.length) fail('R07', 'E_UNMATCHED', k, null, [r.id])
      if (hits.length > 1 && (b.joinMode === 'expand' || rel.cardinality === 'one_to_one'))
        fail('R07', 'E_JOIN_FANOUT', k, 1, [r.id, ...hits.slice(0, 2).map((t) => t.id)])
      let matched = false
      for (const t of hits) {
        if (t.values[child.geoColumn!] !== r.values[d.geoColumn!]) fail('R05', 'E_SCOPE', k)
        if (b.joinMode === 'semijoin' && (matched || (filter.size && !filter.has(t.id)))) continue
        pairs.push([r, t])
        matched = true
      }
    }
    if ([...index.keys()].some((k) => !used.has(k))) fail('R07', 'E_UNMATCHED')
    if (pairs.length < rows.length) fail('R09', 'U_COVERAGE')
  } else if (b.relation || (den && e !== d)) fail('R07', 'E_REF')
  if (b.joinMode !== 'semijoin' && b.childFilterKeys.length) fail('R07', 'E_SCOPE')
  if (issues.some((v) => ['E_TIME', 'E_SCOPE', 'E_BOUNDARY'].includes(v.code)) || !pairs.length)
    return result()
  const ns: string[] = [],
    ds: string[] = []
  function read(r: Row, c: Column, f: string) {
    const value = r.values[c.id]
    if (value == null) {
      fail('R09', 'U_CELL', c.id, null, [r.id])
      return null
    }
    try {
      const v = dec(value)
      if (sign(v) < 0) fail('R09', 'E_NEGATIVE_COUNT', value, 0, [r.id])
      if (['person', '人', '件', 'count', 'household'].includes(c.unit || '') && !v.endsWith('/1'))
        fail('R09', 'E_COUNT', value, null, [r.id])
      return mul(v, f)
    } catch {
      fail('R09', 'E_NUMBER', value, null, [r.id])
      return null
    }
  }
  for (const [r, t] of pairs) {
    refs.push(r.id)
    const x = read(r, n, aFactor),
      y = den ? read(e === d ? r : t, den, bFactor) : null
    if (x) ns.push(x)
    if (y) {
      if (y === zero) fail('R09', 'E_ZERO_DENOM', 0, null, [r.id])
      else ds.push(y)
      if (x && cmp(x, y) > 0) fail('R03', 'E_POPULATION', x, y, [r.id])
    }
  }
  if (ns.length === pairs.length) {
    if (b.method === 'total') draft = sum(ns)
    else if (ds.length === ns.length)
      draft =
        b.method === 'ratio_of_sums'
          ? div(sum(ns), sum(ds))
          : div(sum(ns.map((v, j) => div(v, ds[j]))), q(ns.length))
  }
  if (
    !issues.some(
      (v) => v.code !== 'E_JOIN_FANOUT' && !(v.code === 'E_WEIGHT' && v.actual === b.method),
    ) &&
    (!den || e) &&
    kind(i)
  ) {
    try {
      expected = reference(i, s, d, n, e, den)
      if (!issues.length && expected !== draft) fail('R11', 'E_REFERENCE_MISMATCH', draft, expected)
    } catch {
      fail('R11', 'U_REFERENCE')
    }
  }
  if (!draft && !issues.length) fail('R11', 'U_REFERENCE')
  return result()
}

export function evaluatePlan(p: Project, plan = p.plan) {
  const i = p.inquiry
  const unknown = (code: string) => ({
    draft: null,
    expected: null,
    refs: [] as string[],
    state: 'U' as State,
    issues: [
      { ruleId: 'R01', state: 'U', code, actual: null, expected: null, refs: [], scope: i.id },
    ] as Issue[],
  })
  if (i.queryType !== 'descriptive') return unknown('U_CAUSAL')
  if (!plan || !kind(i)) return unknown('U_UNSUPPORTED')
  if (kind(i) !== 'total' && !i.denominator) return unknown('U_META')
  if (!['total', 'ratio_of_sums', 'mean_of_group_rates'].includes(plan.primary.method))
    return unknown('U_UNSUPPORTED')
  const a = evaluate(p, plan.primary, i.scope)
  if (i.kind !== 'comparison' && !plan.secondary) return a
  if (i.kind !== 'comparison' || !i.otherScope || !plan.secondary) return unknown('U_UNSUPPORTED')
  const b = evaluate(p, plan.secondary, i.otherScope)
  const issues = [...a.issues, ...b.issues]
  const s = i.scope,
    t = i.otherScope
  function mismatch(code: string) {
    issues.push({
      ruleId: 'R10',
      state: code.startsWith('E') ? 'F' : 'U',
      code,
      actual: t,
      expected: s,
      scope: i.id,
      refs: [],
    })
  }
  if (s.geo.boundaryVersion && t.geo.boundaryVersion && s.geo.boundaryVersion !== t.geo.boundaryVersion)
    mismatch('E_BOUNDARY')
  if (
    (s.geo.level && t.geo.level && s.geo.level !== t.geo.level) ||
    (s.time.kind !== 'unknown' && t.time.kind !== 'unknown' && s.time.kind !== t.time.kind) ||
    (s.time.definition && t.time.definition && s.time.definition !== t.time.definition)
  )
    mismatch('E_SCOPE')
  if (
    kind(i) === 'group_mean' &&
    byId(p.datasets, plan.primary.dataset)?.grain !== byId(p.datasets, plan.secondary.dataset)?.grain
  )
    mismatch('E_SCOPE')
  if (!identical(s.time, t.time)) {
    const relative = (v: Scope) => [
      v.time.start?.slice(4),
      v.time.end?.slice(4),
      Number(v.time.end?.slice(0, 4)) - Number(v.time.start?.slice(0, 4)),
    ]
    if (
      ![s, t].every((v) => [v.time.start, v.time.end].every((x) => /^\d{4}(-\d\d-\d\d)?$/.test(x || '')))
    )
      mismatch('U_META')
    else if (!identical(relative(s), relative(t))) mismatch('E_TIME')
  }
  const delta = (x: string | null, y: string | null) => (x && y ? sub(x, y) : null)
  return {
    draft: delta(a.draft, b.draft),
    expected: issues.some((x) => x.ruleId === 'R10') ? null : delta(a.expected, b.expected),
    issues,
    state: and(issues.map((v) => v.state)),
    refs: [...a.refs, ...b.refs],
  }
}
function* branches(p: Project, scope: Scope): Generator<Branch> {
  const methodId = method(p.inquiry)
  for (const join of [false, true])
    for (const d of p.datasets) {
      const metrics = d.columns.filter((c) => c.role === 'measure')
      for (const n of metrics) {
        const base = {
          dataset: d.id,
          numeratorColumn: n.id,
          method: methodId,
          scope,
          childFilterKeys: [],
        }
        if (!join) {
          const cols = methodId === 'total' ? [] : metrics.filter((c) => c !== n)
          for (const c of cols.length ? cols : [null])
            yield { ...base, denominatorColumn: c?.id ?? null, relation: null, joinMode: 'none' }
        } else if (methodId !== 'total')
          for (const r of p.relations.filter((v) => v.parentDataset === d.id)) {
            for (const c of byId(p.datasets, r.childDataset)?.columns || [])
              if (c.role === 'measure' && !byId(d.columns, c.id))
                yield { ...base, denominatorColumn: c.id, relation: r.id, joinMode: 'expand' }
          }
      }
    }
}
export function core(matrix: string[][]) {
  const covers = (set: string[]) => matrix.every((row) => row.some((id) => set.includes(id)))
  if (!matrix.length || matrix.some((row) => !row.length)) return []
  const ids = [...new Set(matrix.flat())].sort()
  if (ids.length <= 12) {
    const subsets = Array.from({ length: 2 ** ids.length }, (_, mask) =>
      ids.filter((_, j) => mask & (1 << j)),
    ).sort((a, b) => a.length - b.length)
    return subsets.find(covers)!
  }
  let result = ids
  for (const id of ids) {
    const rest = result.filter((k) => k !== id)
    if (covers(rest)) result = rest
  }
  return result
}
function search(p: Project, limit: number) {
  const candidates: { plan: Plan; state: State; failures: string[] }[] = []
  const i = p.inquiry
  let cut = false
  outer: for (const a of branches(p, i.scope)) {
    for (const b of i.kind === 'comparison' && i.otherScope ? branches(p, i.otherScope) : [null]) {
      if (candidates.length >= limit) {
        cut = true
        break outer
      }
      const plan = { id: 'P' + (candidates.length + 1), primary: a, secondary: b }
      const v = evaluatePlan(p, plan)
      candidates.push({
        plan,
        state: v.state,
        failures: [
          ...new Set(v.issues.filter((x) => x.state === 'F').map((x) => x.ruleId + ':' + x.code)),
        ],
      })
    }
  }
  const feasibility = or(
    candidates.map((x) => x.state),
    cut,
  )
  return {
    feasibility,
    candidates,
    cut,
    core: feasibility === 'F' ? core(candidates.map((v) => v.failures)) : [],
  }
}
export const axes: Inquiry['lockedAxes'] = [
  'time',
  'geo',
  'population',
  'measure',
  'denominator',
  'grouping',
]
export function metricOf(c: Column): Metric {
  const { population, measure, definitionRevision, unit } = c
  return { population, measure, definitionRevision, unit }
}
function alternatives(p: Project) {
  const i = p.inquiry
  const options: {
    inquiry: Inquiry
    changes: string[]
    cost: (number | null)[]
    state: State
    plan: Plan | null
  }[] = []
  const unlocked = axes.filter((a) => !i.lockedAxes.includes(a))
  const seen = new Set<string>()
  let cut = false,
    work = 0
  if (unlocked.length && i.queryType === 'descriptive')
    outer: for (const d of p.datasets) {
      const cols = d.columns.filter((c) => c.role === 'measure')
      for (const n of cols)
        for (const den of unlocked.includes('denominator') && kind(i) !== 'total' ? cols : [null]) {
          for (let mask = 1; mask < 2 ** unlocked.length; mask++) {
            if (++work > 4096) {
              cut = true
              break outer
            }
            const next = { ...i, scope: { ...i.scope }, numerator: { ...i.numerator } }
            const changes: string[] = []
            for (const [idx, a] of unlocked.entries())
              if (mask & (1 << idx)) {
                const before = canonical(next)
                if (a === 'time') next.scope.time = d.scope.time
                if (a === 'geo') next.scope.geo = d.scope.geo
                if (a === 'population') next.numerator.population = n.population
                if (a === 'measure')
                  next.numerator = { ...metricOf(n), population: next.numerator.population }
                if (a === 'denominator' && den) next.denominator = metricOf(den)
                if (a === 'grouping') next.grouping = d.grain
                if (before !== canonical(next)) changes.push(a)
              }
            const id = canonical(next)
            if (!changes.length || seen.has(id)) continue
            seen.add(id)
            const z = search({ ...p, inquiry: next }, 4096)
            if (z.feasibility === 'F') continue
            const year = (s: Scope) =>
              /^\d{4}/.test(s.time.start || '') ? Number(s.time.start!.slice(0, 4)) : NaN
            const diff = Math.abs(year(next.scope) - year(i.scope))
            const cost = [
              changes.length,
              changes.includes('time') ? (Number.isNaN(diff) ? null : diff) : 0,
              ...['geo', 'measure', 'population'].map((a) => +changes.includes(a)),
            ]
            options.push({
              inquiry: next,
              changes,
              cost,
              state: z.feasibility,
              plan: z.candidates.find((c) => c.state === 'T')?.plan ?? null,
            })
          }
        }
    }
  const frontier = options.filter(
    (x) =>
      !options.some(
        (y) =>
          x.state === y.state &&
          x.cost.every((v, j) => v !== null && y.cost[j] !== null && v >= y.cost[j]!) &&
          x.cost.some((v, j) => v! > y.cost[j]!),
      ),
  )
  return { options: frontier, limited: cut }
}
export function compile(p: Project, limit = 4096) {
  const table = search(p, Math.min(limit, 4096)),
    selected = evaluatePlan(p)
  const diagnostics = selected.issues.map((d) => ({
    ...d,
    constraintId: d.ruleId + ':' + d.code,
    messageKey: d.code,
    severity: d.state === 'F' ? 'error' : 'unknown',
    evidenceRefs: d.refs,
    suggestedAction: ['R04', 'R05', 'R10'].includes(d.ruleId)
      ? '問いと表の範囲を比較'
      : 'R08' === d.ruleId
        ? '計画を見直す'
        : '元の表と意味宣言を確認',
  }))
  return {
    ...table,
    selected,
    diagnostics,
    ...(table.feasibility === 'T' ? { options: [], limited: false } : alternatives(p)),
  }
}

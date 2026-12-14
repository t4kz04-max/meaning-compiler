import type { AuditCase } from './AuditCase'
import { validCase, unique } from './schema'
import { q, zero, add, mul, sub, sum, sign, cmp, canonical } from './math'
export type Model = AuditCase['model']
export type Bound = Extract<Model, { kind: 'bounded_outcome' }>
export type Equiv = Extract<Model, { kind: 'equivalence' }>
export type Comp = Extract<Model, { kind: 'composition' }>
type Term = { id: string; a: string; h: number }
export type Assignment = Record<string, number>
const big = (xs: number[]) => xs.reduce((s, x) => s + BigInt(x), 0n)
const count = (v: { k: number; n: number }) => {
  if (v.k > v.n) throw Error('E_POPULATION')
  return q(v.k, v.n)
}
const order = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
export function lowerAffine(m: Bound | Equiv) {
  let c = zero
  const terms: Term[] = []
  if (m.kind === 'bounded_outcome') {
    const { left: l, right: r } = m
    for (const v of [l, r]) if ('k' in v && v.k + v.f + v.u !== v.n) throw Error('E_TOTAL')
    c = sub(count(l), 'd' in r ? q(r.n, r.d) : count(r))
    terms.push({ id: l.variableId, a: q(1, l.n), h: l.u })
    if ('k' in r) {
      if (r.variableId === l.variableId) {
        if (canonical(l) !== canonical(r)) throw Error('E_REF')
        terms[0].a = zero
      } else terms.push({ id: r.variableId, a: q(-1, r.n), h: r.u })
    }
  } else {
    if (!unique(m.groups.map((g) => g.id))) throw Error('E_REF')
    const n = big(m.groups.map((g) => g.n))
    for (const g of m.groups) {
      count(g)
      const coefficient = (method: string) =>
        method === 'ratio_of_sums' ? q(1, n) : q(1, BigInt(g.n) * BigInt(m.groups.length))
      terms.push({ id: g.id, a: sub(coefficient(m.leftMethod), coefficient(m.rightMethod)), h: g.n })
    }
  }
  return { c, terms: terms.sort(order) }
}
export function analyzeBounds(m: Bound | Equiv) {
  const form = lowerAffine(m)
  const endpoint = (direction: number) => {
    const assignment = Object.fromEntries(
      form.terms.map((t) => [t.id, sign(t.a) === direction ? t.h : 0]),
    )
    const value = add(form.c, sum(form.terms.map((t) => mul(t.a, q(assignment[t.id])))))
    return { assignment, value }
  }
  return { form, min: endpoint(-1), max: endpoint(1) }
}
function bounded(m: Bound) {
  const b = analyzeBounds(m),
    op = m.operator
  const truth = (d: string) =>
    ({
      gt: sign(d) > 0,
      ge: sign(d) >= 0,
      lt: sign(d) < 0,
      le: sign(d) <= 0,
      eq: d === zero,
      ne: d !== zero,
    })[op]
  const first = truth(b.min.value)
  let status = first !== truth(b.max.value) ? 'SENSITIVE' : first ? 'ROBUST' : 'REFUTED'
  let checked = 0,
    hit: Assignment | null = null
  const size = b.form.terms.reduce((s, t) => s * (BigInt(t.h) + 1n), 1n)
  if (['eq', 'ne'].includes(op) && sign(b.min.value) < 0 && sign(b.max.value) > 0) {
    const visit = (i: number, d: string, a: Assignment): void => {
      if (checked >= 4096 || hit) return
      const t = b.form.terms[i]
      if (!t) {
        checked++
        if (d === zero) hit = a
        return
      }
      for (let x = 0; x <= t.h && checked < 4096 && !hit; x++)
        visit(i + 1, add(d, mul(t.a, q(x))), { ...a, [t.id]: x })
    }
    visit(0, b.form.c, {})
    status = hit ? 'SENSITIVE' : BigInt(checked) < size ? 'UNKNOWN' : op === 'eq' ? 'REFUTED' : 'ROBUST'
  }
  const range = (v: Bound['right']) =>
    'd' in v ? [q(v.n, v.d), q(v.n, v.d)] : [count(v), q(v.k + v.u, v.n)]
  return {
    kind: m.kind,
    status,
    ...b,
    left: range(m.left),
    right: range(m.right),
    size: String(size),
    checked,
    limit: 4096,
    hit: hit as Assignment | null,
  }
}
export function analyzeEquivalence(m: Equiv) {
  const b = analyzeBounds(m)
  const evaluate = (method: string, x: Assignment) =>
    method === 'ratio_of_sums'
      ? q(big(m.groups.map((g) => x[g.id])), big(m.groups.map((g) => g.n)))
      : mul(q(1, m.groups.length), sum(m.groups.map((g) => q(x[g.id], g.n))))
  const values = (x: Assignment) => [evaluate(m.leftMethod, x), evaluate(m.rightMethod, x)]
  const observed = values(Object.fromEntries(m.groups.map((g) => [g.id, g.k])))
  const example =
    b.max.value !== zero ? b.max.assignment : b.min.value !== zero ? b.min.assignment : null
  return {
    kind: m.kind,
    status: example ? 'REFUTED' : 'ROBUST',
    ...b,
    observed,
    example,
    values: example ? values(example) : null,
  }
}
export function analyzeComposition(m: Comp, approved: boolean) {
  const rows = [...m.strata].sort(order)
  if (!unique(rows.map((r) => r.id))) throw Error('E_REF')
  const totals = (side: 'left' | 'right') => ({
    n: big(rows.map((r) => r[side].n)),
    k: big(rows.map((r) => r[side].k)),
  })
  const l = totals('left'),
    r = totals('right')
  const overall = [q(l.k, l.n), q(r.k, r.n)]
  const strata = rows.map((v) => {
    const a = count(v.left),
      b = count(v.right)
    return {
      id: v.id,
      a,
      b,
      d: sub(a, b),
      wa: q(v.left.n, l.n),
      wb: q(v.right.n, r.n),
      w: approved ? q(BigInt(v.left.n) + BigInt(v.right.n), l.n + r.n) : null,
    }
  })
  const ds = strata.map((s) => s.d).sort(cmp)
  const reversal = strata.every((s) => sign(s.d) !== 0 && sign(s.d) === -cmp(overall[0], overall[1]))
  const common = approved
    ? (['a', 'b'] as const).map((key) => sum(strata.map((s) => mul(s.w!, s[key]))))
    : null
  // Older standalone cases ask whether the right rate exceeds the left.
  const op = m.operator ?? 'lt'
  const holds = (d: number) => ({ gt: d > 0, ge: d >= 0, lt: d < 0, le: d <= 0 })[op]
  const low = approved ? sign(ds[0]) : cmp(overall[0], overall[1])
  const high = approved ? sign(ds.at(-1)!) : low
  const status = holds(low) !== holds(high) ? 'SENSITIVE' : holds(low) ? 'ROBUST' : 'REFUTED'
  return { kind: m.kind, status, overall, strata, reversal, common, range: [ds[0], ds.at(-1)!] }
}
export function auditClaim(a: AuditCase, approved = false) {
  try {
    if (
      !validCase(a) ||
      (a.sourceKind === 'linked_project' && (!a.projectId || !a.planHash || !a.revision))
    )
      throw Error('E_SCHEMA')
    const missing = Object.entries(a.prerequisites).filter(
      ([k, v]) => k !== 'evidence' && v !== 'confirmed',
    )
    if (missing.length) throw Error('U_META ' + missing.map((x) => x[0]).join(', '))
    const m = a.model
    return m.kind === 'bounded_outcome'
      ? bounded(m)
      : m.kind === 'composition'
        ? analyzeComposition(m, approved)
        : analyzeEquivalence(m)
  } catch (e) {
    return { kind: 'invalid' as const, status: 'UNKNOWN', error: String(e) }
  }
}
export type Result = ReturnType<typeof auditClaim>

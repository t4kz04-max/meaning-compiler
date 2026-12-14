import type { AuditCase } from './AuditCase'
import type { Result, Assignment } from './audit'
import { canonical, hash, q, add, div, mul, sub, cmp, zero, sign, sum } from './math'
import { validCase } from './schema'
export type Certificate = {
  engine: string
  modelHash: string
  approved: boolean
  ruleId: string
  result: Result
}
function ensure(ok: unknown) {
  if (!ok) throw Error('E_CERTIFICATE')
}
function same(a: unknown, b: unknown) {
  ensure(canonical(a) === canonical(b))
}
export async function verifyCertificate(a: AuditCase, c: Certificate, approved = false) {
  try {
    ensure(
      validCase(a) &&
        c.engine === '2.0.0' &&
        c.approved === approved &&
        (await hash(a)) === c.modelHash,
    )
    if (a.sourceKind === 'linked_project') ensure(a.projectId && a.planHash && a.revision)
    for (const [key, value] of Object.entries(a.prerequisites))
      if (key !== 'evidence') same(value, 'confirmed')
    const m = a.model,
      r = c.result
    const keys = (obj: object, expected: string) =>
      same(Object.keys(obj).sort(), expected.split(' ').sort())
    keys(c, 'engine modelHash approved ruleId result')
    keys(
      r,
      'kind status ' +
        (m.kind === 'composition'
          ? 'overall strata reversal common range'
          : m.kind === 'equivalence'
            ? 'form min max observed example values'
            : 'form min max left right size checked limit hit'),
    )
    same(c.ruleId, '08/' + m.kind)
    same(m.kind, r.kind)
    const rate = (g: { k: number; n: number }) => {
      ensure(g.n >= g.k)
      return q(g.k, g.n)
    }
    if (m.kind === 'composition' && r.kind === 'composition') {
      const rows = new Map(m.strata.map((v) => [v.id, v]))
      same(rows.size, m.strata.length)
      same(
        r.strata.map((s) => s.id),
        [...rows.keys()].sort(),
      )
      let na = 0n,
        nb = 0n
      for (const v of rows.values()) {
        na += BigInt(v.left.n)
        nb += BigInt(v.right.n)
      }
      let x = zero,
        y = zero,
        u = zero,
        v = zero,
        lo = q(2),
        hi = q(-2)
      for (const s of r.strata) {
        const { left: l, right: t } = rows.get(s.id)!
        const a = rate(l),
          b = rate(t),
          d = sub(a, b),
          wa = q(l.n, na),
          wb = q(t.n, nb),
          w = approved ? add(q(l.n, na + nb), q(t.n, na + nb)) : null
        same(s, { id: s.id, a, b, d, wa, wb, w })
        x = add(x, mul(wa, a))
        y = add(y, mul(wb, b))
        if (w) {
          u = add(u, mul(w, a))
          v = add(v, mul(w, b))
        }
        if (cmp(lo, d) > 0) lo = d
        if (cmp(hi, d) < 0) hi = d
      }
      same(
        [r.overall, r.range, r.common, r.reversal],
        [
          [x, y],
          [lo, hi],
          approved ? [u, v] : null,
          (cmp(x, y) > 0 && sign(hi) < 0) || (cmp(x, y) < 0 && sign(lo) > 0),
        ],
      )
      // Independent vertex test, using reconstructed rates.
      const op = m.operator ?? 'lt'
      const votes = (approved ? r.strata.map((t) => cmp(t.a, t.b)) : [cmp(x, y)]).map((d) => {
        const oriented = op.startsWith('l') ? -d : d
        return oriented >= (op.endsWith('e') ? 0 : 1)
      })
      same(r.status, votes.every(Boolean) ? 'ROBUST' : votes.some(Boolean) ? 'SENSITIVE' : 'REFUTED')
      return true
    }
    if (r.kind === 'invalid' || r.kind === 'composition' || m.kind === 'composition') return false
    const bounds = new Map<string, number>()
    if (m.kind === 'bounded_outcome') {
      for (const g of [m.left, m.right])
        if ('u' in g) {
          same(g.n, g.k + g.u + g.f)
          if (bounds.has(g.variableId)) same(g, m.left)
          bounds.set(g.variableId, g.u)
        }
    } else
      for (const g of m.groups) {
        rate(g)
        ensure(!bounds.has(g.id))
        bounds.set(g.id, g.n)
      }
    const ids = [...bounds.keys()].sort()
    const direct = (z: Assignment) => {
      if (m.kind === 'bounded_outcome') {
        const value = (g: typeof m.right) => ('d' in g ? q(g.n, g.d) : q(g.k + z[g.variableId], g.n))
        return [value(m.left), value(m.right)]
      }
      const ratio = div(sum(m.groups.map((g) => q(z[g.id]))), sum(m.groups.map((g) => q(g.n))))
      const mean = div(sum(m.groups.map((g) => q(z[g.id], g.n))), q(m.groups.length))
      return [m.leftMethod, m.rightMethod].map((method) => (method === 'ratio_of_sums' ? ratio : mean))
    }
    const diff = (z: Assignment) => {
      const [x, y] = direct(z)
      return sub(x, y)
    }
    const zeros = Object.fromEntries(ids.map((k) => [k, 0]))
    const base = diff(zeros)
    keys(r.form, 'c terms')
    same(r.form.c, base)
    same(r.form.terms.length, ids.length)
    const low = { ...zeros },
      high = { ...zeros }
    const total = m.kind === 'equivalence' ? sum(m.groups.map((g) => q(g.n))) : zero
    ids.forEach((id, i) => {
      const h = bounds.get(id)!
      let a: string
      if (m.kind === 'equivalence') {
        const gap = sub(div(q(1), total), div(q(1, m.groups.length), q(h)))
        a =
          m.leftMethod === m.rightMethod ? zero : m.leftMethod === 'ratio_of_sums' ? gap : sub(zero, gap)
      } else a = sub(diff({ ...zeros, [id]: 1 }), base)
      same(r.form.terms[i], { id, h, a })
      if (sign(a) > 0) high[id] = h
      if (sign(a) < 0) low[id] = h
    })
    const min = diff(low),
      max = diff(high)
    same(r.min, { assignment: low, value: min })
    same(r.max, { assignment: high, value: max })
    if (m.kind === 'equivalence' && r.kind === 'equivalence') {
      same(r.observed, direct(Object.fromEntries(m.groups.map((g) => [g.id, g.k]))))
      const witness = max !== zero ? high : min !== zero ? low : null
      same(r.example, witness)
      same(r.values, witness ? direct(witness) : null)
      same(r.status, witness ? 'REFUTED' : 'ROBUST')
      return true
    }
    if (m.kind !== 'bounded_outcome' || r.kind !== 'bounded_outcome') return false
    const all = Object.fromEntries(bounds)
    const [l, t] = direct(zeros),
      [L, T] = direct(all)
    same(
      [r.left, r.right],
      [
        [l, L],
        [t, T],
      ],
    )
    const size = [...bounds.values()].reduce((n, h) => n * (BigInt(h) + 1n), 1n)
    let checked = 0,
      hit = null
    const op = m.operator
    let conclusion = ''
    if (op === 'eq' || op === 'ne') {
      let possible = min === zero || max === zero
      if (sign(min) < 0 && sign(max) > 0) {
        for (let i = 0n; i < size && i < 4096n; i++) {
          let index = i
          const z = { ...zeros }
          for (const k of [...ids].reverse()) {
            const radix = BigInt(bounds.get(k)!) + 1n
            z[k] = Number(index % radix)
            index /= radix
          }
          checked++
          if (diff(z) === zero) {
            hit = z
            possible = true
            break
          }
        }
        if (!hit && BigInt(checked) < size) conclusion = 'UNKNOWN'
      }
      if (!conclusion)
        conclusion =
          possible && min !== max ? 'SENSITIVE' : possible === (op === 'eq') ? 'ROBUST' : 'REFUTED'
    } else {
      const [a, b] = op.startsWith('l') ? [-sign(max), -sign(min)] : [sign(min), sign(max)]
      const threshold = op.endsWith('e') ? 0 : 1
      conclusion = a >= threshold ? 'ROBUST' : b < threshold ? 'REFUTED' : 'SENSITIVE'
    }
    same([r.checked, r.hit, r.size, r.limit, r.status], [checked, hit, String(size), 4096, conclusion])
    return true
  } catch {
    return false
  }
}

import type { Dataset, Inquiry, Scope, Column } from './Project'
import { q, dec, zero, mul, div, add } from './math'
// Direct scan by inquiry. Each entity contributes exactly once.
export function reference(i: Inquiry, s: Scope, d: Dataset, n: Column, e?: Dataset, b?: Column) {
  const kind = i.kind === 'comparison' ? i.comparisonKind : i.kind
  const areas = new Set(s.geo.ids)
  function read(table: Dataset, c: Column, unit: string | null) {
    const items = new Map<string, string>()
    for (const row of table.rows) {
      if (!areas.has(row.values[table.geoColumn!]!)) continue
      const key = JSON.stringify(table.key.map((k) => row.values[k]))
      if (items.has(key)) throw Error('duplicate')
      const value = dec(row.values[c.id]!)
      items.set(key, c.unit === unit ? value : mul(value, c.unit === 'g' ? q(1, 1000) : q(1000)))
    }
    return items
  }
  const a = read(d, n, i.numerator.unit)
  const total = [...a.values()].reduce(add, zero)
  if (kind === 'total') return total
  const den = read(e!, b!, i.denominator!.unit)
  if (kind === 'rate') return div(total, [...den.values()].reduce(add, zero))
  let r = zero
  if (e !== d) throw Error('U_REFERENCE')
  for (const [id, v] of a) r = add(r, div(v, den.get(id)!))
  return div(r, q(a.size))
}

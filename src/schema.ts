import project from '../design/contracts.schema.json'
import original from '../design/audit_case.schema.json'
import type { Project } from './Project'
import type { AuditCase } from './AuditCase'
import { dec } from './math'
// RC2 adds one optional field to the frozen composition exchange format.
const audit = structuredClone(original)
const composition = audit.properties.model.oneOf.find((x) => x.properties.kind.const === 'composition')!
Object.assign(composition.properties, { operator: { enum: ['gt', 'ge', 'lt', 'le'] } })
// Interpreter limited to the keywords used by the two frozen schemas.
function matches(x: unknown, s: any, defs: any): boolean {
  if (s.$ref) return matches(x, defs[s.$ref.split('/').pop()], defs)
  if (s.anyOf) return s.anyOf.some((r: unknown) => matches(x, r, defs))
  if (s.oneOf) return s.oneOf.filter((r: unknown) => matches(x, r, defs)).length === 1
  if (s.enum) return s.enum.includes(x)
  if ('const' in s) return x === s.const
  const t =
    x === null ? 'null' : Array.isArray(x) ? 'array' : Number.isSafeInteger(x) ? 'integer' : typeof x
  if (![s.type].flat().includes(t)) return false
  if (typeof x === 'number') return !(x < s.minimum)
  if (typeof x === 'string') return x.length <= 65536 && (!s.minLength || !!x.trim())
  if (Array.isArray(x))
    return (
      !(x.length < s.minItems) &&
      (!s.uniqueItems || new Set(x).size === x.length) &&
      x.every((v) => matches(v, s.items, defs))
    )
  if (t === 'object' && x)
    return (
      (s.required || []).every((k: string) => Object.hasOwn(x, k)) &&
      Object.entries(x).every(([k, v]) => {
        const rule =
          s.properties && Object.hasOwn(s.properties, k) ? s.properties[k] : s.additionalProperties
        return rule && k.length <= 65536 && matches(v, rule, defs)
      })
    )
  return true
}
export function validCase(x: unknown): x is AuditCase {
  return matches(x, audit, {})
}
export const unique = (a: string[]) => new Set(a).size === a.length
export function validateProject(x: unknown): Project {
  if (!matches(x, project, project.$defs)) throw Error('E_SCHEMA プロジェクト形式・版を確認してください')
  const p = x as Project
  if (!unique(p.datasets.map((d) => d.id)) || !unique(p.relations.map((r) => r.id)))
    throw Error('E_REF ID重複')
  let count = 0
  for (const d of p.datasets) {
    count += d.rows.length
    if (count > 100000 || d.columns.length > 256) throw Error('U_LIMIT')
    const ids = d.columns.map((c) => c.id)
    if (
      !unique(ids) ||
      !unique(d.rows.map((r) => r.id)) ||
      !unique(d.key) ||
      !unique(d.scope.geo.ids) ||
      [...d.key, ...(d.geoColumn ? [d.geoColumn] : [])].some((k) => !ids.includes(k)) ||
      ids.some((k) => Object.hasOwn(Object.prototype, k))
    )
      throw Error('E_REF 列・行・キーを確認')
    const numbers = d.columns.filter((c) => c.datatype === 'decimal')
    for (const r of d.rows) {
      if (Object.keys(r.values).some((k) => !ids.includes(k))) throw Error('E_REF 未定義列')
      for (const c of numbers) {
        const v = r.values[c.id]
        if (v != null) dec(v)
      }
    }
  }
  return p
}

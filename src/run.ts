import { compile, kind, identical } from './engine'
import { validateProject, unique } from './schema'
import { hash, dec, pair, div, q } from './math'
import type { Entry, Settings } from './data'
import type { Branch } from './Project'
import type { AuditCase } from './AuditCase'
import { auditClaim, type Model } from './audit'
import { verifyCertificate, type Certificate } from './verify'
export function validateEntry(x: Entry) {
  const s = x.settings
  validateProject(x.p)
  if (
    x.files &&
    (!Array.isArray(x.files) ||
      x.files.some(
        (v) =>
          !Number.isSafeInteger(v.bytes) ||
          v.bytes < 0 ||
          typeof v.fileName !== 'string' ||
          typeof v.id !== 'string',
      ))
  )
    throw Error('ファイル参照が不正です')
  if (s?.trial !== undefined && (!Number.isSafeInteger(s.trial) || s.trial < 0))
    throw Error('仮想入力の形式エラー')
  if (
    !s ||
    !['composition', 'bounded_outcome', 'equivalence', 'none'].includes(s.mode) ||
    !['gt', 'lt', 'ge', 'le', 'eq', 'ne'].includes(s.operator) ||
    (s.checks !== undefined &&
      (!Array.isArray(s.checks) ||
        s.checks.length > 3 ||
        s.checks.some((v) => typeof v !== 'boolean'))) ||
    (s.mode === 'composition' && ['eq', 'ne'].includes(s.operator)) ||
    typeof s.approved !== 'boolean' ||
    typeof s.threshold !== 'string'
  )
    throw Error('E_SCHEMA 監査設定')
  return x
}
export function assumptions(mode: Settings['mode']) {
  if (mode === 'none') return []
  return [
    '対象と数え方は各行で共通で、分子は分母の一部です',
    '分母は固定で、区画に重複も抜けもありません',
    mode === 'composition'
      ? '両群で同じ基準の層を使い、各層を対応付けられます'
      : mode === 'equivalence'
        ? '各区画の成功数を、他の区画と独立に 0 からその総数まで変えられます'
        : '未確認分は総数に含まれ、各区画で独立に成功数を変えられます（未確認がなければ該当なし）',
  ]
}
function derive({ p, settings: s }: Entry, z: ReturnType<typeof compile>) {
  const issue = (msg: string): never => {
    throw Error(msg)
  }
  const plan = p.plan ?? issue('計画を選んでください')
  const pending = assumptions(s.mode).filter((_, j) => !s.checks?.[j])
  if (pending.length)
    issue('未確認の前提が ' + pending.length + ' 件あります。根拠がある項目だけ確認してください。')
  const bounded = s.mode === 'bounded_outcome'
  const conditional =
    z.selected.state === 'U' &&
    z.feasibility === 'U' &&
    bounded &&
    z.selected.issues.length &&
    z.selected.issues.every((v) => v.code === 'U_CELL' && v.actual === 'k')
  if (!conditional && (z.selected.state !== 'T' || z.feasibility !== 'T'))
    issue('問いと計画の検査を確認してください')
  if (kind(p.inquiry) !== 'rate' || p.inquiry.queryType !== 'descriptive')
    issue('記述的な全体率のみ監査できます')
  if (!!p.inquiry.otherScope !== (p.inquiry.kind === 'comparison')) issue('比較範囲を確認してください')
  const unit = p.inquiry.numerator.unit
  if (!unit || !['person', '人', 'count', '件', 'household', '世帯', '個', '名'].includes(unit))
    issue('成功と失敗に分けられる人数・件数の宣言が必要です')
  const evidence: string[] = []
  function read(b: Branch) {
    if (b.joinMode !== 'none' || b.method !== 'ratio_of_sums') issue('同表の全体率を選んでください')
    const t = p.datasets.find((d) => d.id === b.dataset)!
    for (const id of [b.numeratorColumn, b.denominatorColumn])
      if (t.columns.find((c) => c.id === id)?.unit !== unit)
        issue('分子・分母の元単位を確認してください')
    const ids = new Set(b.scope.geo.ids)
    const layers = t.key.filter((k) => k !== t.geoColumn)
    const rows = t.rows
      .filter((r) => ids.has(r.values[t.geoColumn!]!))
      .map((r) => {
        const v = r.values
        const integer = (value: string | null) => {
          if (value == null || !/^\d+$/.test(value) || !Number.isSafeInteger(+value))
            return issue('非負整数の件数が必要です')
          return +value
        }
        const n = integer(v[b.denominatorColumn!])
        const missing = v[b.numeratorColumn] == null
        const k = integer(missing ? v.known : v[b.numeratorColumn])
        const u = b.numeratorColumn === 'k' && 'u' in v ? integer(v.u) : 0
        if (
          missing &&
          (!t.columns.some(
            (c) => c.id === 'u' && c.datatype === 'decimal' && c.status === 'confirmed',
          ) ||
            !t.columns.some(
              (c) => c.id === 'known' && c.datatype === 'decimal' && c.status === 'confirmed',
            ))
        )
          issue('内訳の列定義を確認してください')
        if (!n || k + u > n || missing !== u > 0 || (u && !bounded) || (u && v.known == null))
          issue('既知件数・未確認数・固定分母を確認してください')
        const area = v[t.geoColumn!]!
        evidence.push(JSON.stringify([t.id, r.id, b.numeratorColumn, b.denominatorColumn, area]))
        return {
          area,
          id: layers.length === 1 ? v[layers[0]]! : area,
          k,
          n,
          u,
          variableId: JSON.stringify([t.id, r.id, b.numeratorColumn]),
        }
      })
    if (
      !rows.length ||
      layers.length > 1 ||
      !t.key.includes(t.geoColumn!) ||
      !unique(rows.map((r) => r.id))
    )
      issue('区画が空、重複、または複合キーです')
    return { rows, t, layers }
  }
  const a = read(plan.primary),
    b = plan.secondary ? read(plan.secondary) : null
  if (b && (a.t !== b.t || a.rows.some((x) => plan.secondary!.scope.geo.ids.includes(x.area))))
    issue('同一表の互いに素な比較群を指定してください')
  let model: Model
  if (s.mode === 'composition') {
    if (
      !b ||
      a.layers.length !== 1 ||
      a.rows.length !== b.rows.length ||
      plan.primary.scope.geo.ids.length !== 1 ||
      plan.secondary!.scope.geo.ids.length !== 1
    )
      return issue('2群と共通の層が必要です')
    const lookup = new Map(b.rows.map((r) => [r.id, r]))
    const strata = a.rows.map(({ id, k, n }) => {
      const other = lookup.get(id) ?? issue('共通の層が不足しています')
      return { id, left: { k, n }, right: { k: other.k, n: other.n } }
    })
    if (s.operator === 'eq' || s.operator === 'ne') return issue('比較方向を選んでください')
    model = {
      kind: 'composition',
      operator: s.operator,
      strata: strata as [(typeof strata)[number], ...typeof strata],
    }
  } else if (s.mode === 'equivalence') {
    if (b) issue('ひとつの範囲に絞ってください')
    const groups = a.rows.map(({ id, k, n }) => ({ id, k, n }))
    model = {
      kind: 'equivalence',
      groups: groups as [(typeof groups)[number], ...typeof groups],
      leftMethod: 'mean_of_group_rates',
      rightMethod: 'ratio_of_sums',
    }
  } else {
    const cell = (x: typeof a) => {
      // The sum of independent integer intervals [0,u_i] attains every integer in [0,sum u_i].
      const totals = (key: 'k' | 'u' | 'n') => x.rows.reduce((acc, row) => acc + BigInt(row[key]), 0n)
      if (totals('n') > BigInt(Number.MAX_SAFE_INTEGER)) issue('合計件数が安全な整数範囲を超えました')
      const [k, u, n] = [Number(totals('k')), Number(totals('u')), Number(totals('n'))]
      const variableId =
        x.rows.length === 1
          ? x.rows[0].variableId
          : JSON.stringify(x.rows.map((row) => row.variableId).sort())
      return { k, u, n, variableId, f: n - k - u }
    }
    const threshold = () => {
      const [n, d] = pair(div(dec(s.threshold), q(100)))
      if (n < 0n || n > d) issue('閾値は0〜100%です')
      return { n: Number(n), d: Number(d) }
    }
    model = {
      kind: 'bounded_outcome',
      operator: s.operator,
      left: cell(a),
      right: b ? cell(b) : threshold(),
    }
  }
  return { model, evidence, conditional: !!conditional }
}
export async function run(x: Entry, prior?: unknown) {
  validateEntry(x)
  const { p, settings: s } = x
  const z = compile(p),
    inputHash = await hash(x)
  const base = { ...z, inputHash }
  const unknown = (reason: string) => ({ ...base, reason, audit: null })
  try {
    if (s.mode === 'none') return unknown('結論カードを選択できます')
    const { model, evidence, conditional } = derive(x, z)
    if (
      s.trial !== undefined &&
      (model.kind === 'bounded_outcome'
        ? s.trial > model.left.u
        : model.kind !== 'composition' || s.trial > 100)
    )
      return unknown('仮想入力が範囲外です')
    const a: AuditCase = {
      id: inputHash,
      version: '2.0.0',
      projectId: p.id,
      revision: p.revision,
      planHash: await hash(p.plan),
      sourceKind: 'linked_project',
      model,
      prerequisites: {
        typeCompatible: 'confirmed',
        partitionAndCoverage: 'confirmed',
        scopeComparable: 'confirmed',
        independence: 'confirmed',
        fixedDenominators: 'confirmed',
        evidence: evidence as [string, ...string[]],
      },
    }
    const approved = s.mode === 'composition' && s.approved
    const result = auditClaim(a, approved)
    if (result.kind === 'invalid') return unknown('入力した件数・範囲・比較条件を確認してください。')
    const certificate: Certificate = {
      approved,
      engine: '2.0.0',
      modelHash: await hash(a),
      ruleId: '08/' + model.kind,
      result,
    }
    const audit = {
      a,
      certificate,
      conditional,
      scope: p.inquiry,
      limitations: '宣言した固定分母・独立区画内のみ。因果、有意差、母集団への一般化は対象外。',
    }
    if (
      (prior !== undefined && !identical(prior, audit)) ||
      !(await verifyCertificate(a, certificate, approved))
    )
      return unknown('E_CERTIFICATE 証拠が一致しません')
    return { ...base, audit, reason: '' }
  } catch (e) {
    return unknown(e instanceof Error ? e.message : '入力の形式を確認してください')
  }
}
export type Run = Awaited<ReturnType<typeof run>>

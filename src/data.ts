import type { Project, Dataset, Column, Branch, Inquiry, Metric } from './Project'
import { validateProject, unique } from './schema'
import { axes, method } from './engine'
import { dec, uid } from './math'
import first from '../design/fixtures/01_denominator_wrong.json'
import join from '../design/fixtures/05_join_fanout.json'
import year from '../design/fixtures/07_wrong_year.json'
export const maxBytes = 25 * 1024 * 1024
export function decodeCSV(bytes: ArrayBuffer, encoding = '自動') {
  for (const name of encoding === '自動' ? ['UTF-8', 'Shift_JIS'] : [encoding]) {
    try {
      const text = new TextDecoder(name, { fatal: true }).decode(bytes)
      if (!text.includes(String.fromCharCode(0))) return { name, text }
    } catch {
      /* Retry with the next selected encoding. */
    }
  }
  throw Error('文字コードを読み取れません。Excel で「CSV UTF-8」を選んで保存し直してください。')
}
export function suggest(header: string[]) {
  const index = (pattern: RegExp) => header.findIndex((h) => pattern.test(h.trim()))
  return {
    area: index(/^(地域|地区|クラス|市|群|組|区分|学校|area|district|group)$/i),
    layer: index(/^(層|学年|階級|年齢層|layer|stratum)$/i),
    k: index(/^(参加(者)?|確認済み成功|成功(者)?|分子|k|participants?)(数|人数)?$/i),
    n: index(/^(対象(者)?|総|全体|合計|母|分母|n|eligible)(数|人数)?$|^人数$/i),
    u: index(/^(未確認(者)?|欠測|不明|u)(数|人数)?$/i),
  }
}
export function parseCSV(text: string, sep = ',', skipEmpty = false) {
  if (new TextEncoder().encode(text).length > maxBytes) throw Error('25 MiB を超えています')
  text = text.replace(/^\uFEFF/, '')
  const rows: string[][] = []
  let row: string[] = [],
    field = '',
    quoted = false,
    closed = false,
    record = 0
  for (let j = 0; j <= text.length; j++) {
    const c = text[j]
    if (field.length > 65536) throw Error('セルが長すぎます')
    if (quoted) {
      if (c == null) throw Error('引用符が閉じていません')
      if (c === '"') {
        if (text[j + 1] === '"') {
          field += '"'
          j++
        } else {
          quoted = false
          closed = true
        }
      } else field += c
    } else if (c === sep || c === '\n' || c === '\r' || c == null) {
      if (c == null && !row.length && !field && !closed) break
      row.push(field)
      closed = false
      field = ''
      if (row.length > 256) throw Error('256 列を超えています')
      if (c !== sep) {
        if (c === '\r' && text[j + 1] === '\n') j++
        record++
        if (record > 100001) throw Error('10万行を超えています')
        if (row.every((v) => !v.trim())) {
          if (skipEmpty) {
            row = []
            continue
          }
          throw Error(record + ' 行目は空行です。空行を除く場合は読込設定を変更してください。')
        }
        if (rows.length && row.length !== rows[0].length)
          throw Error(record + ' 行目の列数を確認してください ｜ ' + row.join(' / ').slice(0, 140))
        rows.push(row)
        row = []
        if (rows.length > 100001) throw Error('10万行を超えています')
      }
    } else if (closed) throw Error('引用符の後に文字があります')
    else if (c === '"') {
      if (field) throw Error('引用符の位置が不正です')
      quoted = true
    } else field += c
  }
  if (rows.length < 2 || !unique(rows[0]) || rows[0].some((s) => !s.trim()))
    throw Error('見出しの重複・空欄とデータ行を確認')
  return rows
}
export type Settings = {
  trial?: number
  mode: 'none' | 'composition' | 'bounded_outcome' | 'equivalence'
  approved: boolean
  operator: 'gt' | 'lt' | 'ge' | 'le' | 'eq' | 'ne'
  threshold: string
  checks?: boolean[]
  confirmed?: boolean // RC1 archives only. Never sufficient to authorize an audit.
}
export const initial: Settings = {
  mode: 'none',
  approved: false,
  operator: 'gt',
  threshold: '60',
  checks: [],
}
export type Entry = {
  p: Project
  settings: Settings
  files?: { id: string; fileName: string; bytes: number }[]
}
export function blank(): Entry {
  const p = structuredClone(first) as Project
  p.id = uid()
  p.datasets = []
  p.plan = null
  const i = p.inquiry
  i.scope = {
    time: { kind: 'instant', start: null, end: null, definition: null },
    geo: { level: null, boundaryVersion: null, ids: [] },
  }
  i.grouping = null
  Object.assign(i, participation())
  return { p, settings: { ...initial } }
}
export const participation = (): { numerator: Metric; denominator: Metric } => ({
  numerator: { measure: '参加者数', population: '参加者', unit: '人', definitionRevision: 'v1' },
  denominator: { measure: '対象者数', population: '対象者', unit: '人', definitionRevision: 'v1' },
})
export const undeclared = () => {
  const empty: Metric = { measure: null, population: null, unit: null, definitionRevision: null }
  return { numerator: { ...empty }, denominator: { ...empty } }
}
export const completeMetric = (v: Metric) =>
  !!(v.measure?.trim() && v.population?.trim() && v.definitionRevision?.trim() && v.unit?.trim())
export type Mapping = {
  pair?: [string, string]
  numerator: Metric
  denominator: Metric
  trimNumbers?: boolean
  skipEmpty?: boolean
  encoding?: string
  keepPlan?: boolean
  fileName?: string
  bytes?: number
  area: number
  layer: number
  k: number
  n: number
  u: number
  title: string
  license: string
  date: string
  level: string
  boundary: string
  confirmed: boolean
  hash: string
  synthetic: boolean
}
export function mapTable(input: Entry, cells: string[][], m: Mapping): Entry {
  const { p, settings, files = [] } = structuredClone(input)
  if (files.reduce((sum, file) => sum + file.bytes, 0) + (m.bytes || 0) > maxBytes)
    throw Error('入力合計は25 MiBまでです')
  const i = p.inquiry
  const total = method(i) === 'total'
  if (total) m = { ...m, u: -1, n: -1 }
  const fields = [m.area, m.k, ...(total ? [] : [m.n]), ...[m.layer, m.u].filter((j) => j >= 0)]
  if (fields.some((j) => !cells[0][j]) || !unique(fields.map(String)))
    throw Error('列の重複・未選択を確認')
  if (!m.numerator || (!total && !m.denominator)) throw Error('表の列の意味を設定してください')
  if (m.confirmed && (!completeMetric(m.numerator) || (!total && !completeMetric(m.denominator))))
    throw Error(
      '指標・対象・単位・定義版を入力してください。未宣言なら「未確認のまま登録」で情報不足として扱います。',
    )
  if (!total && !i.denominator) throw Error('問いの分母を設定してください')
  if (
    m.confirmed &&
    (!m.license.trim() || !m.title.trim() || !m.date || !m.level.trim() || !m.boundary.trim())
  )
    throw Error('出典、利用条件、時点、地域単位、境界版が必要です')
  let serial = p.datasets.length + 1
  while (p.datasets.some((d) => d.id === 'D' + serial)) serial++
  const id = 'D' + serial
  // Keep an empty declaration unknown instead of creating an empty identifier.
  const normalize = (metric: Metric): Metric => ({
    measure: metric.measure?.trim() || null,
    population: metric.population?.trim() || null,
    unit: metric.unit?.trim() || null,
    definitionRevision: metric.definitionRevision?.trim() || null,
  })
  m = {
    ...m,
    numerator: normalize(m.numerator),
    denominator: total ? m.denominator : normalize(m.denominator),
  }
  const status = m.confirmed ? 'confirmed' : 'unknown'
  const evidence = m.confirmed
    ? (m.synthetic ? '設計用合成例' : '利用者による宣言') +
      ' ' +
      m.title +
      [m.encoding, m.skipEmpty ? '空行を除外' : '', m.trimNumbers ? '数値前後の空白を除去' : '']
        .filter(Boolean)
        .map((v) => ' ／ ' + v)
        .join('')
    : null
  const columns: Column[] = cells[0].map((label, j) => {
    const metric = j === m.k ? m.numerator : !total && j === m.n ? m.denominator : null
    const key = j === m.area || j === m.layer
    return {
      label,
      id:
        j === m.area
          ? 'area'
          : j === m.layer
            ? 'layer'
            : j === m.k
              ? 'k'
              : j === m.u
                ? 'u'
                : !total && j === m.n
                  ? 'n'
                  : 'c' + j,
      role: metric ? 'measure' : j === m.area ? 'geo' : key ? 'key' : 'other',
      datatype: metric || j === m.u ? 'decimal' : 'string',
      population: null,
      unit: null,
      definitionRevision: null,
      measure: null,
      ...metric,
      subsetOf: j === m.k && !total ? m.denominator.population : null,
      status,
      additivity: metric ? 'additive' : 'unknown',
      evidence,
    }
  })
  const rows = cells.slice(1).map((row, j) => {
    const values: Record<string, string | null> = Object.fromEntries(
      columns.map((c, t) => [c.id, row[t] || null]),
    )
    const rowInfo = j + 2 + ' 行目（取込後） ｜ ' + row.join(' / ').slice(0, 140)
    for (const c of columns)
      if (c.datatype === 'decimal' && values[c.id] != null) {
        if (m.trimNumbers) values[c.id] = values[c.id]!.trim() || null
        if (values[c.id] != null)
          try {
            dec(values[c.id]!)
          } catch {
            throw Error(
              c.label + ' の数値を確認してください。前後の空白は読込設定で除けます。' + rowInfo,
            )
          }
      }
    if (!values.area?.trim()) throw Error('地域・群の空欄 ' + rowInfo)
    if (m.u >= 0) {
      if (
        total ||
        !values.u ||
        !values.k ||
        !values.n ||
        ![values.k, values.n, values.u].every((x) => /^\d+$/.test(x) && Number.isSafeInteger(+x)) ||
        +values.u + +values.k > +values.n
      )
        throw Error('成功・総数・未確認の内訳を確認 ' + rowInfo)
      values.known = values.k
      if (+values.u > 0) values.k = null
    }
    return { id: id + '-' + (j + 1), values }
  })
  if (m.u >= 0) columns.push({ ...columns[m.k], id: 'known', label: '確認済み成功', role: 'other' })
  const ids = [...new Set(rows.map((r) => r.values.area!))]
  const scope = {
    time: {
      kind: 'instant' as const,
      start: m.date || null,
      end: m.date || null,
      definition: '同日基準',
    },
    geo: { ids, level: m.level || null, boundaryVersion: m.boundary || null },
  }
  const d: Dataset = {
    id,
    title: m.title || id,
    revision: '1',
    source: {
      kind: m.synthetic ? 'synthetic' : 'user',
      title: m.title || id,
      url: null,
      license: m.license || null,
      sha256: m.hash || null,
      checkedAt: m.confirmed ? new Date().toISOString() : null,
      status,
    },
    scope,
    key: m.layer >= 0 ? ['area', 'layer'] : ['area'],
    grain: m.layer >= 0 ? 'layer' : m.level || null,
    geoColumn: 'area',
    partition: {
      disjoint: m.confirmed ? 'yes' : 'unknown',
      coverage: m.confirmed ? 'complete' : 'unknown',
      evidence,
    },
    columns,
    rows,
  }
  p.datasets.push(d)
  const compare = i.kind === 'comparison'
  if (!p.plan || !m.keepPlan) {
    if (
      compare &&
      ids.length > 2 &&
      !m.pair &&
      (!i.scope.geo.ids.length || !i.otherScope?.geo.ids.length)
    )
      throw Error('比較する2群を選択してください')
    if (
      m.pair &&
      (!compare ||
        m.pair.length !== 2 ||
        m.pair[0] === m.pair[1] ||
        !m.pair.every((id) => ids.includes(id)))
    )
      throw Error('表にある異なる2群を選択してください')
    const populate = (scope0: Inquiry['scope'] | null, index: number) => {
      const s = structuredClone(scope)
      if (scope0?.time.start) s.time = structuredClone(scope0.time) as typeof s.time
      if (m.pair) s.geo.ids = [m.pair[index]]
      else if (scope0?.geo.ids.length) s.geo.ids = [...scope0.geo.ids]
      else if (compare) s.geo.ids = ids.slice(index, index + 1)
      if (scope0?.geo.level) s.geo.level = scope0.geo.level
      if (scope0?.geo.boundaryVersion) s.geo.boundaryVersion = scope0.geo.boundaryVersion
      return s
    }
    i.scope = populate(i.scope, 0)
    if (compare) i.otherScope = populate(i.otherScope, 1)
    i.grouping ??= d.grain
    const branch = (s: Inquiry['scope']): Branch => ({
      dataset: id,
      numeratorColumn: 'k',
      denominatorColumn: total ? null : 'n',
      scope: structuredClone(s),
      method: method(i),
      joinMode: 'none',
      relation: null,
      childFilterKeys: [],
    })
    p.plan = {
      id: 'draft',
      primary: branch(i.scope),
      secondary: i.otherScope ? branch(i.otherScope) : null,
    }
    settings.trial = undefined
    settings.operator = 'gt'
    settings.mode =
      total || method(i) !== 'ratio_of_sums'
        ? 'none'
        : m.u >= 0
          ? 'bounded_outcome'
          : compare && m.layer >= 0
            ? 'composition'
            : compare
              ? 'bounded_outcome'
              : 'equivalence'
  }
  settings.approved = false
  settings.checks = []
  if (settings.mode === 'composition' && !m.keepPlan && p.plan?.secondary) {
    const totals = (branch: Branch) => {
      let n = 0n,
        k = 0n
      for (const row of rows)
        if (branch.scope.geo.ids.includes(row.values.area!)) {
          if (!/^\d+$/.test(row.values.n || '') || !/^\d+$/.test(row.values.k || '')) return null
          n += BigInt(row.values.n!)
          k += BigInt(row.values.k!)
        }
      return n ? { k, n } : null
    }
    const a = totals(p.plan.primary),
      b = totals(p.plan.secondary)
    if (a && b && a.k * b.n < b.k * a.n) settings.operator = 'lt'
  }
  if (m.fileName) files.push({ id, fileName: m.fileName, bytes: m.bytes || 0 })
  return { p: validateProject(p), settings, files }
}
export const demos = [
  '構成比の逆転',
  '未確認の40人',
  '偶然の一致',
  '分母の違い',
  '結合の落とし穴',
  '足りない年',
]
export function demo(j: number): Entry {
  const x = blank()
  if (j >= 3) {
    const p = structuredClone([first, join, year][j - 3]) as Project
    p.id = x.p.id
    p.inquiry.lockedAxes = [...axes]
    return { p, settings: x.settings }
  }
  if (j !== 2) {
    x.p.inquiry.kind = 'comparison'
    x.p.inquiry.comparisonKind = 'rate'
  }
  const cells = parseCSV(
    [
      '群,層,参加,対象\nA,第1層,9,10\nA,第2層,20,100\nB,第1層,80,100\nB,第2層,1,10',
      '群,参加,対象,未確認\nA,45,100,40\nB,60,100,0',
      '地区,参加,対象\na,5,10\nb,50,100',
    ][j],
  )
  return mapTable(x, cells, {
    ...participation(),
    area: 0,
    layer: j === 0 ? 1 : -1,
    k: j === 0 ? 2 : 1,
    n: j === 0 ? 3 : 2,
    u: j === 1 ? 3 : -1,
    title: '設計用合成例・' + demos[j],
    date: '2020-10-01',
    level: '地区',
    boundary: '合成版1',
    license: '教材用合成値（設計08）',
    confirmed: true,
    hash: '',
    synthetic: true,
  })
}

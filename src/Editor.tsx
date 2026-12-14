import { useState, useRef } from 'react'
import type { Entry, Mapping } from './data'
import {
  decodeCSV,
  participation,
  undeclared,
  completeMetric,
  suggest,
  mapTable,
  maxBytes,
  parseCSV,
} from './data'
import { hash, uid } from './math'
import { axes, kind, method } from './engine'
import type { Dataset, Inquiry, Scope, Metric } from './Project'
export const methods = {
  ratio_of_sums: '人数全体の割合',
  mean_of_group_rates: '区画別の割合の平均',
  total: '合計',
}
export const axisNames = {
  time: '時点',
  geo: '地域',
  measure: '指標',
  population: '対象',
  denominator: '分母',
  grouping: '区画',
}
const translations: Record<string, string> = {
  participant_count: '参加者数',
  eligible_count: '対象者数',
  population_count: '人口',
  district: '地区',
  city: '市',
  'synthetic-v1': '合成版1',
  area: '地域',
  school: '学校',
  person: '人',
  participants: '参加者',
  eligible: '対象者',
  population: '人口',
  none: '結合なし',
  expand: '親を展開',
  semijoin: '親を一度ずつ集計',
  layer: '層',
}
export const ja = (s: string | null | undefined) =>
  s ? (Object.hasOwn(translations, s) ? translations[s] : s) : '未設定'
export const scopeText = (s: Scope) =>
  [s.time.start || '時点未設定', s.geo.ids.join('・') || '地域未設定'].join('　')
export const question = (i: Inquiry) =>
  scopeText(i.scope) +
  (i.otherScope ? ' − ' + scopeText(i.otherScope) : '') +
  ' ｜ ' +
  ja(i.numerator.measure) +
  (kind(i) === 'total' ? '' : ' ÷ ' + ja(i.denominator?.measure)) +
  ' の' +
  methods[method(i)] +
  (i.otherScope ? 'の差' : '') +
  'は？'
export function InquiryForm({ entry, apply }: { entry: Entry; apply: (x: Entry, msg: string) => void }) {
  const [i, set] = useState(() => structuredClone(entry.p.inquiry))
  const update = (patch: Partial<Inquiry>) => set({ ...i, ...patch })
  const field = (label: string, v: string | null, edit: (s: string) => void) => (
    <label>
      {label}
      <input value={v || ''} onChange={(e) => edit(e.target.value)} />
    </label>
  )
  const metric = (k: 'numerator' | 'denominator', v: Metric) => (
    <fieldset>
      <legend>{k === 'numerator' ? '調べる量' : '分母'}</legend>
      {(['measure', 'population', 'definitionRevision', 'unit'] as const).map((key, j) => (
        <div key={key}>
          {field(['指標', '対象', '定義版', '単位'][j], v[key], (x) =>
            update({ [k]: { ...v, [key]: x || null } }),
          )}
        </div>
      ))}
    </fieldset>
  )
  const scope = (key: 'scope' | 'otherScope', s: Scope) => (
    <fieldset>
      <legend>{key === 'scope' ? '調べる範囲' : '比較先'}</legend>
      {field('基準日・開始日', s.time.start, (v) =>
        update({
          [key]: {
            ...s,
            time: {
              ...s.time,
              kind: s.time.kind === 'period' ? 'period' : 'instant',
              start: v || null,
              end: s.time.kind === 'period' ? s.time.end : v || null,
              definition: s.time.definition || '同日基準',
            },
          },
        }),
      )}
      {s.time.kind === 'period' &&
        field('終了日', s.time.end, (v) =>
          update({ [key]: { ...s, time: { ...s.time, end: v || null } } }),
        )}
      {field('地域・群（カンマ区切り）', s.geo.ids.join(','), (v) =>
        update({ [key]: { ...s, geo: { ...s.geo, ids: v ? v.split(',') : [] } } }),
      )}
      {field('地域単位', s.geo.level, (v) =>
        update({ [key]: { ...s, geo: { ...s.geo, level: v || null } } }),
      )}
      {field('境界版', s.geo.boundaryVersion, (v) =>
        update({ [key]: { ...s, geo: { ...s.geo, boundaryVersion: v || null } } }),
      )}
    </fieldset>
  )
  return (
    <section>
      <h2>問いを組み立てる</h2>
      <p className="neutral">{question(i)}</p>
      <p>
        2群の割合や学年別の違いを調べるなら「2条件の比較」を選びます。未確認者がいる場合も、既知の総数から割合の範囲を調べられます。
      </p>
      <label>
        問いの種類
        <select
          value={i.kind}
          onChange={(e) => {
            const k = e.target.value as Inquiry['kind']
            update({
              kind: k,
              comparisonKind: k === 'comparison' ? 'rate' : null,
              otherScope: k === 'comparison' ? { ...i.scope, geo: { ...i.scope.geo, ids: [] } } : null,
              denominator:
                k === 'total'
                  ? null
                  : i.denominator || {
                      population: null,
                      measure: null,
                      definitionRevision: null,
                      unit: null,
                    },
            })
          }}
        >
          <option value="total">合計</option>
          <option value="rate">割合</option>
          <option value="group_mean">区画別割合の平均</option>
          <option value="comparison">2条件の比較</option>
        </select>
      </label>
      {i.kind === 'comparison' && (
        <label>
          比較する量
          <select
            value={i.comparisonKind || ''}
            onChange={(e) => update({ comparisonKind: e.target.value as Inquiry['comparisonKind'] })}
          >
            <option value="rate">割合</option>
            <option value="total">合計</option>
            <option value="group_mean">区画別平均</option>
          </select>
        </label>
      )}
      <label>
        <input
          type="checkbox"
          checked={i.queryType === 'causal'}
          onChange={(e) => update({ queryType: e.target.checked ? 'causal' : 'descriptive' })}
        />
        原因を調べたい（このアプリでは判定できません）
      </label>
      <h3>何を、誰について調べますか？</h3>
      <p>
        初期値は参加率の例です。定義版は数え方を区別する名前です。次の画面で、表の定義を別に入力して照合します。
      </p>
      <div className="grid">
        {metric('numerator', i.numerator)}
        {i.denominator && kind(i) !== 'total' && metric('denominator', i.denominator)}
      </div>
      <details open={!!entry.p.datasets.length}>
        <summary>範囲と区画（空欄なら表の登録時に指定）</summary>
        <div className="grid">
          {scope('scope', i.scope)}
          {i.otherScope && scope('otherScope', i.otherScope)}
        </div>
        {!entry.p.datasets.length && <p>範囲の空欄は、表の登録時に指定できます。</p>}
        {field('区画の単位', i.grouping, (v) => update({ grouping: v || null }))}
      </details>
      {field('探究メモ（解析しません）', i.note, (v) => update({ note: v }))}
      <details open={!!entry.p.datasets.length}>
        <summary>変更候補をロック</summary>
        <p>チェックを外した項目だけ別の条件を探します。直接編集は下の承認で反映します。</p>
        <div className="tools">
          {axes.map((a) => (
            <label key={a}>
              <input
                type="checkbox"
                checked={i.lockedAxes.includes(a)}
                onChange={(e) =>
                  update({
                    lockedAxes: e.target.checked
                      ? [...i.lockedAxes, a]
                      : i.lockedAxes.filter((k) => k !== a),
                  })
                }
              />
              {axisNames[a]}
            </label>
          ))}
        </div>
      </details>
      <button
        className="primary"
        onClick={() => {
          const x = structuredClone(entry)
          x.p.inquiry = i
          const plan = x.p.plan
          if (plan) {
            plan.primary.scope = i.scope
            plan.secondary = i.otherScope
              ? { ...(plan.secondary || plan.primary), scope: i.otherScope }
              : null
          }
          if (i.kind !== entry.p.inquiry.kind || i.comparisonKind !== entry.p.inquiry.comparisonKind) {
            x.settings.mode =
              kind(i) === 'rate'
                ? i.otherScope &&
                  x.p.datasets.find((d) => d.id === plan?.primary.dataset)?.key.length === 2
                  ? 'composition'
                  : 'bounded_outcome'
                : 'none'
            x.settings.operator = 'gt'
          }
          x.settings.approved = false
          apply(x, '問い・ロックを承認')
        }}
      >
        問いを承認して進む
      </button>
    </section>
  )
}
export function Table({ d }: { d: Dataset }) {
  const [page, set] = useState(0)
  return (
    <section>
      <h3>
        {d.title} ・ {d.rows.length}行
      </h3>
      <p>
        {d.source.kind === 'synthetic' ? '合成例' : '持込資料'} ｜{' '}
        {d.source.status === 'confirmed' ? '宣言済み' : '出典未確認'} ｜ {d.source.title} ／{' '}
        {d.source.license || '許諾未確認'}
      </p>
      <small>
        {d.scope.time.start || '基準日未設定'} ／ {ja(d.scope.geo.level)}{' '}
        {ja(d.scope.geo.boundaryVersion)} ／ キー{' '}
        {d.key.map((k) => d.columns.find((c) => c.id === k)?.label || ja(k)).join(' + ')} ／ 空欄は未確認
      </small>
      <div className="scroll" tabIndex={0} role="region" aria-label={d.title + ' の表'}>
        <table>
          <thead>
            <tr>
              <th>行</th>
              {d.columns.map((c) => (
                <th key={c.id}>{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {d.rows.slice(page * 25, page * 25 + 25).map((r, j) => (
              <tr key={r.id}>
                <th title={r.id}>{page * 25 + j + 1}</th>
                {d.columns.map((c) => (
                  <td key={c.id}>{r.values[c.id]}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {d.rows.length > 25 && (
        <div>
          表示 {page * 25 + 1} 〜 {Math.min(page * 25 + 25, d.rows.length)} 行{' '}
          <button disabled={!page} onClick={() => set(page - 1)}>
            前へ
          </button>
          <button disabled={(page + 1) * 25 >= d.rows.length} onClick={() => set(page + 1)}>
            次へ
          </button>
        </div>
      )}
      <details>
        <summary>列の意味・宣言の根拠</summary>
        <pre>{JSON.stringify({ ...d, rows: undefined }, null, 2)}</pre>
      </details>
    </section>
  )
}
export function OutsideGroups({ groups, selected }: { groups: string[]; selected: string[] }) {
  const included = new Set(selected)
  const outside = groups.filter((id) => !included.has(id))
  if (!outside.length) return null
  return (
    <p className="neutral">
      比較対象外の{outside.length}群 ｜{' '}
      {outside
        .slice(0, 6)
        .map((id) => '「' + id + '」')
        .join('、')}
      {outside.length > 6 && ' ほか'}。元の表には全群を残します。
    </p>
  )
}
export function Importer({ entry, apply }: { entry: Entry; apply: (x: Entry, msg: string) => void }) {
  const [cells, set] = useState<string[][]>([]),
    [error, err] = useState(''),
    [encoding, encode] = useState('自動')
  const [file, store] = useState<File>(),
    serial = useRef(0)
  const [m, M] = useState<Mapping>({
    ...undeclared(),
    ...suggest([]),
    confirmed: false,
    date: '',
    title: '',
    level: '地区',
    boundary: '',
    hash: '',
    license: '',
    synthetic: false,
  })
  const [propose, choose] = useState(false)
  const inquiry = entry.p.inquiry
  const total = kind(inquiry) === 'total'
  const prior = [inquiry.scope.geo.ids, inquiry.otherScope?.geo.ids || []]
  const [chosen, selectGroups] = useState<[string, string]>()
  const groups = [
    ...new Set(
      cells
        .slice(1)
        .map((row) => row[m.area])
        .filter(Boolean),
    ),
  ]
  const canCompare =
    groups.length >= 2 &&
    inquiry.kind === 'rate' &&
    (!prior[0].length || groups.length > 2) &&
    !m.keepPlan
  const comparing = !m.keepPlan && ((canCompare && propose) || inquiry.kind === 'comparison')
  const manual = inquiry.kind === 'comparison' && prior.some((ids) => ids.length > 1)
  const pickPair =
    comparing && groups.length > 2 && (!manual || !!chosen || prior.some((ids) => !ids.length))
  const pair: [string, string] = chosen || [
    prior[0].length === 1 && groups.includes(prior[0][0]) ? prior[0][0] : '',
    groups.includes(prior[1][0]) ? prior[1][0] : '',
  ]
  const ready = !!pair[0] && !!pair[1] && pair[0] !== pair[1]
  async function load(f: File, code: string, skip: boolean, reset = false) {
    const id = ++serial.current
    set([])
    err('')
    store(f)
    encode(code)
    choose(false)
    selectGroups(undefined)
    const defaults = {
      ...m,
      ...undeclared(),
      skipEmpty: skip,
      ...(reset
        ? {
            title: f.name,
            license: '',
            date: '',
            boundary: '',
            level: '',
            fileName: undefined,
            trimNumbers: false,
          }
        : {}),
    }
    M(defaults)
    try {
      if (f.size > maxBytes) throw Error('ファイルは25 MiBまでです')
      const bytes = await f.arrayBuffer(),
        decoded = decodeCSV(bytes, code)
      const rows = parseCSV(decoded.text, /\.tsv$/i.test(f.name) ? '\t' : ',', skip)
      const digest = await hash(bytes)
      if (id !== serial.current) return
      const mapping = suggest(rows[0])
      M({
        ...defaults,
        ...mapping,
        level: defaults.fileName ? defaults.level : rows[0][mapping.area]?.trim() || '',
        encoding: decoded.name,
        fileName: f.name,
        bytes: f.size,
        hash: digest,
      })
      set(rows)
    } catch (e) {
      if (id === serial.current) err(e instanceof Error ? e.message : 'ファイルを確認してください')
    }
  }
  function register(confirmed: boolean) {
    try {
      const base = structuredClone(entry)
      if (canCompare && propose) {
        base.p.inquiry.kind = 'comparison'
        base.p.inquiry.comparisonKind = 'rate'
        base.p.inquiry.otherScope = structuredClone(base.p.inquiry.scope)
      }
      if (pickPair && !ready) throw Error('比較する異なる2群を選択してください')
      const next = mapTable(base, cells, { ...m, confirmed, pair: pickPair ? pair : undefined })
      apply(
        next,
        (confirmed ? '表の宣言を確認' : '未確認で登録') +
          ' ／ ' +
          m.title +
          ' ／ ' +
          m.encoding +
          (m.skipEmpty ? '・空行除外' : '') +
          (m.trimNumbers ? '・数値前後の空白除去' : '') +
          (canCompare && propose ? '・比較を承認' : '') +
          (pickPair ? ' ／ 比較対象 ' + pair.join(' と ') : ''),
      )
    } catch (e) {
      err(e instanceof Error ? e.message : '表の入力を確認してください')
    }
  }
  return (
    <section
      onChangeCapture={() => {
        if (cells.length) err('')
      }}
    >
      <h2>集計済みの表を登録</h2>
      <p>個人情報は入れないでください。1つの時点の CSV / TSV を選びます。空欄は未確認のまま扱います。</p>
      <p className="neutral">
        推奨は1万行程度までです。Chrome
        での実測（rc.2・3列）では、前提確認から判定まで1万行で約7秒、10万行で約45〜54秒。大きな表では数十秒間、中断を含む操作ができないことがあります。
      </p>
      <details>
        <summary>入力例と列の選び方</summary>
        <pre>{'組,学年,参加,対象\n甲,1,9,10\n甲,2,20,100\n乙,1,80,100\n乙,2,1,10'}</pre>
        群ごとに1行、層がある場合は群と層の組ごとに1行です。未確認列を使う場合、分子には確認済みの成功数を入れ、総数には未確認者も含めます。
      </details>
      <label>
        CSV・TSV ファイル
        <input
          type="file"
          accept=".csv,.tsv"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void load(f, encoding, !!m.skipEmpty, true)
          }}
        />
      </label>
      <details open={!!error && !cells.length}>
        <summary>読込設定 ｜ 文字コード・空行・空白</summary>
        <label>
          文字コード
          <select
            value={encoding}
            onChange={(e) => (file ? load(file, e.target.value, !!m.skipEmpty) : encode(e.target.value))}
          >
            {['自動', 'UTF-8', 'Shift_JIS'].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={!!m.skipEmpty}
            onChange={(e) =>
              file ? load(file, encoding, e.target.checked) : M({ ...m, skipEmpty: e.target.checked })
            }
          />
          すべてのセルが空の行を除く（空白だけの行を含む）
        </label>
        <label>
          <input
            type="checkbox"
            checked={!!m.trimNumbers}
            onChange={(e) => M({ ...m, trimNumbers: e.target.checked })}
          />
          数値の前後の空白を除く
        </label>
        <small>文字コードや空行の設定を変えると列を再推定します。プレビューは整形前の数値です。</small>
      </details>
      {!!cells.length && (
        <>
          <p role="status" className="neutral">
            {m.encoding} ／ {cells.length - 1}{' '}
            行　先頭の最大4行です。文字化けがあれば読込設定を変更してください。
          </p>
          <div className="scroll" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  {cells[0].map((v) => (
                    <th key={v}>{v}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {cells.slice(1, 5).map((r, j) => (
                  <tr key={j}>
                    {r.map((v, k) => (
                      <td key={k}>{v}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>1　列の割り当てを確認</h3>
          <p>見出しから推定しました。層は学年など、群の中の区分です。</p>
          <div className="grid">
            {(['area', 'layer', 'k', 'n', 'u'] as const).map((k, j) =>
              total && j > 2 ? null : (
                <label key={k}>
                  {
                    [
                      '地域・群',
                      '層（任意）',
                      total ? '合計する値' : '分子・確認済み成功数',
                      '分母・総数',
                      '未確認数（任意）',
                    ][j]
                  }
                  <select
                    value={m[k]}
                    onChange={(e) => {
                      if (k === 'area') {
                        choose(false)
                        selectGroups(undefined)
                      }
                      M({ ...m, ...(k === 'k' || k === 'n' ? undeclared() : {}), [k]: +e.target.value })
                    }}
                  >
                    <option value="-1">なし</option>
                    {cells[0].map((v, t) => (
                      <option key={t} value={t}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
              ),
            )}
          </div>
          {canCompare && (
            <label className="neutral">
              <input type="checkbox" checked={propose} onChange={(e) => choose(e.target.checked)} />
              提案 ｜ 問いを「2条件の比較」に変更し、
              {groups.length === 2
                ? groups.join(' と ') + ' を比べる'
                : groups.length + '群から2群を選ぶ'}
            </label>
          )}
          {pickPair && (
            <fieldset>
              <legend>比較する2群を選択</legend>
              <p>比較は2群ずつです。登録すると問いと計画の対象を次の2群に設定します。</p>
              <div className="grid">
                {pair.map((value, j) => (
                  <label key={j}>
                    {j === 0 ? '左の群' : '右の群'}
                    <select
                      value={value}
                      onChange={(e) => {
                        const next: [string, string] = [...pair]
                        next[j] = e.target.value
                        selectGroups(next)
                      }}
                    >
                      <option value="">選択してください</option>
                      {groups.map((id) => (
                        <option key={id} value={id} disabled={id === pair[1 - j]}>
                          {id}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              {ready && <OutsideGroups groups={groups} selected={pair} />}
            </fieldset>
          )}
          {comparing && manual && !pickPair && groups.length > 2 ? (
            <p>
              問いで指定した範囲を維持します。構成比の比較は左右1群ずつです。
              <button onClick={() => selectGroups(['', ''])}>代わりに2群を選び直す</button>
            </p>
          ) : (
            comparing &&
            !pickPair && (
              <p>
                比較する群は、問いの指定を優先し、未指定なら {groups.slice(0, 2).join(' と ')}{' '}
                を使います。
                {manual && '複数の群をまとめた範囲は問いで編集できます。構成比の比較は左右1群ずつです。'}
              </p>
            )
          )}
          <h3>2　この表で実際に数えたもの</h3>
          <p>
            問いとは別に、出典にある定義を記入してください。意味の照合は自己申告に基づきます。未宣言のまま登録すると情報不足になります。
          </p>
          {!total && (
            <button
              onClick={() => {
                err('')
                M({ ...m, ...participation() })
              }}
            >
              出典が参加率の場合のみ入力 ｜ 参加者数（参加者）÷ 対象者数（対象者）・人・v1
            </button>
          )}
          <div className="grid">
            {(['numerator', 'denominator'] as const).map((k, j) =>
              total && j ? null : (
                <fieldset key={k}>
                  <legend>
                    {j ? '分母' : total ? '合計' : '分子'} ｜ {cells[0][j ? m.n : m.k] || '未選択'}
                  </legend>
                  {(['measure', 'population', 'definitionRevision', 'unit'] as const).map((field, i) => (
                    <label key={field}>
                      {['指標', '対象', '定義版', '単位'][i]}
                      <input
                        value={m[k][field] || ''}
                        onChange={(e) => M({ ...m, [k]: { ...m[k], [field]: e.target.value } })}
                      />
                    </label>
                  ))}
                </fieldset>
              ),
            )}
          </div>
          <h3>3　出典と調べた範囲</h3>
          <p>
            確認して登録するには全項目が必要です。地域単位は「組」など、境界版は区分の基準（例　2026年度の組分け）です。
          </p>
          <div className="grid">
            {(['title', 'license', 'date', 'level', 'boundary'] as const).map((k, j) => (
              <label key={k}>
                {['出典・ファイル名', '利用条件', '基準日', '地域単位', '境界版'][j]}
                <input
                  type={k === 'date' ? 'date' : 'text'}
                  value={m[k]}
                  onChange={(e) => M({ ...m, [k]: e.target.value })}
                />
              </label>
            ))}
          </div>
          {entry.p.plan && (
            <label>
              <input
                type="checkbox"
                checked={!!m.keepPlan}
                onChange={(e) => M({ ...m, keepPlan: e.target.checked })}
              />
              現在の計画を維持して表だけ追加する（通常は新しい表で計画を作り直します）
            </label>
          )}
          <p>
            登録すると問いの空欄に表の範囲を使います。出典・利用条件、列の定義、区画の重複や抜けがなく加算できること
            {!total && '、分子が分母に含まれること'}を確認してください。未確認でも後から編集できます。
          </p>
          <div className="tools">
            <button className="primary" onClick={() => register(true)}>
              確認して登録し計画へ
            </button>
            <button onClick={() => register(false)}>未確認のまま登録</button>
          </div>
        </>
      )}
      {error && (
        <p className="U" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}

export function Contracts({ entry, apply }: { entry: Entry; apply: (x: Entry, r: string) => void }) {
  const [draft, set] = useState(() => structuredClone(entry))
  const [index, pick] = useState(
      Math.max(
        0,
        entry.p.datasets.findIndex((d) => d.id === entry.p.plan?.primary.dataset),
      ),
    ),
    [err, error] = useState('')
  const d = draft.p.datasets[index]
  function refresh() {
    set({ ...draft })
  }
  return (
    <section>
      <h2 id="contracts" tabIndex={-1}>
        表の宣言を見直す
      </h2>
      <label>
        表
        <select
          value={index}
          onChange={(e) => {
            set(structuredClone(entry))
            pick(+e.target.value)
            error('')
          }}
        >
          {draft.p.datasets.map((v, j) => (
            <option key={v.id} value={j}>
              {v.title}
            </option>
          ))}
        </select>
      </label>
      <p>宣言は利用者の判断です。元の行は変わりません。以前の宣言は履歴から確認できます。</p>
      <label>
        出典
        <input
          value={d.source.title}
          onChange={(e) => {
            d.source.title = e.target.value
            refresh()
          }}
        />
      </label>
      <label>
        利用条件
        <input
          value={d.source.license || ''}
          onChange={(e) => {
            d.source.license = e.target.value || null
            refresh()
          }}
        />
      </label>
      <label>
        宣言の根拠
        <input
          value={d.partition.evidence || ''}
          onChange={(e) => {
            d.partition.evidence = e.target.value || null
            refresh()
          }}
        />
      </label>
      <div className="grid">
        {d.scope.time.kind === 'instant' && (
          <label>
            基準日
            <input
              type="date"
              value={d.scope.time.start || ''}
              onChange={(e) => {
                d.scope.time.start = d.scope.time.end = e.target.value || null
                refresh()
              }}
            />
          </label>
        )}
        <label>
          地域単位
          <input
            value={d.scope.geo.level || ''}
            onChange={(e) => {
              d.scope.geo.level = e.target.value || null
              refresh()
            }}
          />
        </label>
        <label>
          境界版
          <input
            value={d.scope.geo.boundaryVersion || ''}
            onChange={(e) => {
              d.scope.geo.boundaryVersion = e.target.value || null
              refresh()
            }}
          />
        </label>
      </div>
      <div className="grid">
        {d.columns
          .filter((c) => c.role === 'measure')
          .map((c) => (
            <fieldset key={c.id}>
              <legend>
                {c.label}　{c.status === 'confirmed' ? '宣言済み' : '未確認'}
              </legend>
              {(['measure', 'population', 'unit', 'definitionRevision', 'subsetOf'] as const).map(
                (k, j) => (
                  <label key={k}>
                    {['指標', '対象', '単位', '定義版', '含まれる母集団'][j]}
                    <input
                      value={c[k] || ''}
                      onChange={(e) => {
                        c[k] = e.target.value || null
                        refresh()
                      }}
                    />
                  </label>
                ),
              )}
            </fieldset>
          ))}
      </div>
      <p>
        割合の分子の「含まれる母集団」には分母の対象名を指定してください。表の時点・地域・粒度を含め、全列の意味と加法性、対象の重複がないこと、全体を網羅することを確認してください。
      </p>
      <button
        onClick={() => {
          if (!d.source.title.trim() || !d.source.license?.trim() || !d.partition.evidence?.trim()) {
            error('出典・利用条件・根拠を記入してください')
            return
          }
          if (d.columns.some((c) => c.role === 'measure' && !completeMetric(c))) {
            error('指標・対象・単位・定義版を入力してください')
            return
          }
          if (
            !d.scope.time.start ||
            !d.scope.geo.level?.trim() ||
            !d.scope.geo.boundaryVersion?.trim()
          ) {
            error('基準日・地域単位・境界版を入力してください')
            return
          }
          if (
            !confirm(
              '宣言を確認済みとして保存します。選択中の表なら、問いと計画の空欄に表の時点・地域単位・境界版を使いますか？',
            )
          )
            return
          const x = structuredClone(draft),
            t = x.p.datasets[index]
          if (t.key.length === 1 && t.key[0] === 'area') t.grain = t.scope.geo.level
          if (x.p.plan) {
            for (const [branch, scope] of [
              [x.p.plan.primary, x.p.inquiry.scope],
              [x.p.plan.secondary, x.p.inquiry.otherScope],
            ] as const) {
              if (branch?.dataset !== t.id || !scope) continue
              for (const v of [scope, branch.scope]) {
                if (!v.time.start) v.time = structuredClone(t.scope.time)
                v.geo.level ??= t.scope.geo.level
                v.geo.boundaryVersion ??= t.scope.geo.boundaryVersion
              }
            }
          }
          t.source.status = 'confirmed'
          t.source.checkedAt = new Date().toISOString()
          t.partition.coverage = 'complete'
          t.partition.disjoint = 'yes'
          t.revision += '-user'
          for (const c of t.columns) {
            c.status = 'confirmed'
            c.evidence = '利用者宣言 ' + t.partition.evidence
            if (c.role === 'measure') c.additivity = 'additive'
          }
          x.settings.checks = []
          x.settings.approved = false
          apply(x, '利用者による意味宣言 ' + t.title)
        }}
      >
        宣言を確認して保存
      </button>
      <button
        onClick={() => {
          const x = structuredClone(entry)
          x.p.datasets[index].source.status = 'unknown'
          x.settings.checks = []
          apply(x, '出典を未確認に戻す')
        }}
      >
        出典を未確認に戻す
      </button>
      <p role="alert">{err}</p>
    </section>
  )
}
export function JoinEditor({ entry, apply }: { entry: Entry; apply: (x: Entry, r: string) => void }) {
  const { p } = entry,
    b = p.plan!.primary
  const parent = p.datasets.find((d) => d.id === b.dataset)
  const children = p.datasets.filter((d) => d !== parent)
  const [id, choose] = useState(children[0]?.id),
    [filter, filterBy] = useState('')
  const child = children.find((d) => d.id === id)
  const [pk, pkSet] = useState(parent?.geoColumn || ''),
    [ck, ckSet] = useState(child?.geoColumn || '')
  if (!parent || !child) return null
  function join(mode: 'expand' | 'semijoin') {
    if (
      !pk ||
      !ck ||
      !confirm('指定の列が同じ対象を示し、親1件に子が1件以上対応する関係を宣言しますか？')
    )
      return
    const x = structuredClone(entry),
      v = x.p.plan!.primary
    const key = uid()
    x.p.relations.push({
      id: key,
      parentDataset: b.dataset,
      childDataset: id,
      parentKeys: [pk],
      childKeys: [ck],
      cardinality: 'one_to_many',
      status: 'confirmed',
      evidence: '利用者による対応宣言 ' + new Date().toISOString(),
    })
    v.relation = key
    v.joinMode = mode
    v.childFilterKeys = mode === 'semijoin' && filter ? filter.split(',') : []
    apply(x, '結合条件を宣言 ' + pk + ' = ' + ck)
  }
  return (
    <details>
      <summary>親と子の表を結合して試す</summary>
      <label>
        親　{parent.title}
        <select value={pk} onChange={(e) => pkSet(e.target.value)}>
          {parent.columns.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        子の表
        <select
          value={id}
          onChange={(e) => {
            choose(e.target.value)
            ckSet(children.find((c) => c.id === e.target.value)!.geoColumn || '')
          }}
        >
          {children.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
      </label>
      <label>
        子の対応列
        <select value={ck} onChange={(e) => ckSet(e.target.value)}>
          {child.columns.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <button onClick={() => join('expand')}>対応する子ごとに親を展開</button>
      <label>
        対象とする子の行ID（カンマ区切り、空欄は全件）
        <input value={filter} onChange={(e) => filterBy(e.target.value)} />
      </label>
      <button onClick={() => join('semijoin')}>子を持つ親を一度ずつ集計</button>
      <p>親の一部しか残らない場合、元の問いに対する被覆は未確認になります。</p>
    </details>
  )
}

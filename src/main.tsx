import { useEffect, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { blank, demo, demos, maxBytes, type Entry } from './data'
import { database, download, restore, type Archive, type Snapshot } from './store'
import {
  Contracts,
  JoinEditor,
  Table,
  Importer,
  OutsideGroups,
  InquiryForm,
  question,
  methods,
  axisNames,
  ja,
} from './Editor'
import { Canvas, claim, status, labels } from './Canvas'
import { kind, identical } from './engine'
import { run, type Run } from './run'
import { fmt, dec, sum } from './math'
import './style.css'
const steps = ['問い', 'データ', '計画', '検証・結論', '探究ノート']
const hints: Record<string, string> = {
  E_WEIGHT: '区画を等しく平均するか、人数で重みをつけるか、問いと計画を照合してください。',
  E_TIME: '表と問いの時点が異なります。問いの時点ロックを外すと他の年も探せます。',
  E_JOIN_FANOUT: '同じ親が複数の子に現れます。親キーごとに一度だけ数えてください。',
  E_MEASURE: '指標か定義版が異なります。表と問いで同じ数え方を使っているか確かめてください。',
  E_UNIT: '単位が異なります。分子・分母と問いの単位を照合してください。',
  E_BOUNDARY: '地域区分の基準が一致しません。境界版を照合してください。',
  E_COUNT: '件数には整数を指定してください。',
  E_NUMBER: '数値の形式を確かめてください。',
  E_NEGATIVE_COUNT: '件数に負の数が含まれます。',
  E_KEY: '区画を特定する列に空欄があります。',
  E_UNMATCHED: '親子の対応がない行を確認してください。',
  E_REF: '選択した表と列、結合条件を計画で確認してください。',
  U_UNSUPPORTED: 'この組み合わせは検査の対象外です。問いと計画を見直してください。',
  U_META: '列の定義・対象と部分集合の根拠を確認してください。',
  U_SOURCE: '出典が未確認です。',
  U_CELL: '必要な値が未確認です。元表を調べましょう。',
  U_COVERAGE: '指定範囲の全区画が揃っているか確認してください。',
  E_KEY_DUPLICATE: '同じ粒度のキーが重複しています。',
  U_CAUSAL: '因果の検証は対象外です。',
  E_ZERO_DENOM: '分母が0の区画があります。',
  E_POPULATION: '分子が分母の範囲に収まるか確認してください。',
  E_SCOPE: '指定の地域や期間基準と表を照合してください。',
}
const missing: Record<string, string> = {
  R01: '列の宣言と根拠を確認してください。',
  R02: '指標と定義版を入力してください。',
  R03: '対象と、分子が含まれる母集団を確認してください。',
  R04: '基準日や期間の定義が未確認です。',
  R05: '地域・群、地域単位、境界版を入力してください。',
  R06: '数える単位を入力してください。',
  R07: '区画のキーと関係の根拠を確認してください。',
  R08: '加算できる単位と区画を確認してください。',
}
const directFile = location.protocol === 'file:' || document.documentElement.hasAttribute('data-single')
function distinctDraft({ p }: Entry) {
  const b = p.plan!.primary,
    d = p.datasets.find((d) => d.id === b.dataset)!
  const ids = new Set(b.scope.geo.ids)
  const values = d.rows
    .filter((r) => ids.has(r.values[d.geoColumn!]!))
    .map((r) => r.values[b.numeratorColumn])
  return b.method === 'total' && values.every((v) => v !== null && v !== undefined)
    ? fmt(sum([...new Set(values.map((v) => dec(v!)))]), '')
    : '未確認'
}
const stamp = () => new Date().toISOString()
function snap(entry: Entry, reason: string): Snapshot {
  return { entry, reason, date: stamp() }
}
function Home({ start }: { start: (j: number) => void }) {
  return (
    <>
      <div className="hero">
        <div>
          <small>情報Ⅰ　 /　 データの分析とモデル化</small>
          <h1>
            正しい計算から、
            <br />
            <em>正しくない結論</em>を<br />
            出していませんか？
          </h1>
          <p>問い・集計・結論を検査し、どこまで言えるかを確かめる。</p>
          <div className="tools">
            <button className="primary" onClick={() => start(0)}>
              結論が逆転する体験　→
            </button>
            <button onClick={() => start(-1)}>自分のデータで始める</button>
          </div>
        </div>
        <svg viewBox="0 0 400 310" aria-label="全体と層別で二群の順序が逆転する概念図" role="img">
          <defs>
            <pattern id="dots" width="16" height="16" patternUnits="userSpaceOnUse">
              <circle cx="8" cy="8" r="1" fill="#bbd1ee" />
            </pattern>
          </defs>
          <rect width="400" height="310" rx="22" fill="#e7f0ff" />
          <rect width="400" height="310" rx="22" fill="url(#dots)" />
          {['全体', '層ごと'].map((s, j) => (
            <g key={s} transform={'translate(' + (25 + 220 * j) + ' 44)'}>
              <rect width="130" height="220" rx="14" fill="white" />
              <text x="65" y="36" textAnchor="middle" fill="#244261">
                {s}
              </text>
            </g>
          ))}
          {['A', 'B'].map((s, j) => (
            <g key={s} fill={j ? '#087e74' : '#245da9'}>
              <path
                d={j ? 'M90 125 C200 125 200 214 310 214' : 'M90 214 C200 214 200 125 310 125'}
                stroke={j ? '#087e74' : '#245da9'}
                strokeWidth="9"
                fill="none"
              />
              {[90, 310].map((x, k) => (
                <g key={x}>
                  <circle cx={x} cy={j === k ? 214 : 125} r="26" />
                  <text x={x} y={j === k ? 221 : 132} fill="white" fontSize="21" textAnchor="middle">
                    {s}
                  </text>
                </g>
              ))}
            </g>
          ))}
        </svg>
      </div>
      <h2>合成データで試す</h2>
      <div className="cards">
        {demos.map((name, j) => (
          <button key={j} onClick={() => start(j)}>
            <small>
              0{j + 1}　／　{j < 3 ? '結論の検査' : '計算の基礎'}
            </small>
            <b>{name}　↗</b>
            {
              [
                'どの層でも高いのに、全体では低い？',
                'まだ答えていない人がいたら？',
                '同じ結果なら、方法も同じ？',
                '人と地区、何を同じ重さにする？',
                '学校の数だけ人口が増える？',
                '2020年の表で2024年を語れる？',
              ][j]
            }
          </button>
        ))}
      </div>
    </>
  )
}
function App() {
  const [archive, save] = useState<Archive>(),
    [step, nav] = useState(-1),
    [msg, tell] = useState(''),
    [keys, list] = useState<string[]>([]),
    [report, show] = useState<{ owner: Archive; result: Run }>(),
    [busy, wait] = useState(false),
    [job, retry] = useState(0),
    [update, notify] = useState<ServiceWorker>(),
    [offline, ready] = useState(false)
  const [reflection, reflect] = useState('')
  const active = useRef(0)
  const focusAfterRun = useRef('')
  const worker = useRef<Worker | null>(null)
  const current = archive?.current,
    entry = current?.entry,
    p = entry?.p,
    z = report?.owner === archive ? report?.result : undefined
  function refresh() {
    database('list')
      .then(list)
      .catch(() => tell('端末保存が使えません。JSONをご利用ください'))
  }
  useEffect(() => {
    refresh()
    if (!directFile && 'serviceWorker' in navigator && import.meta.env.PROD)
      navigator.serviceWorker
        .register('./sw.js')
        .then((reg) => {
          const check = () => {
            if (reg.waiting && navigator.serviceWorker.controller) notify(reg.waiting)
          }
          check()
          reg.addEventListener('updatefound', () =>
            reg.installing?.addEventListener('statechange', check),
          )
          return navigator.serviceWorker.ready
        })
        .then(() => ready(true))
        .catch(() => tell('キャッシュ準備失敗。ローカル配布をご利用ください'))
    const back = () => nav(-1)
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [])
  useEffect(() => {
    if (!archive) return
    const token = ++active.current
    wait(true)
    show(undefined)
    const finish = (result: Run) => {
      if (token !== active.current) return
      wait(false)
      if (archive.inputHash && archive.inputHash !== result.inputHash) {
        result.audit = null
        result.reason = 'E_CERTIFICATE 保存時から入力が変わりました'
      }
      show({ owner: archive, result })
    }
    const fallback = () => {
      if (token !== active.current) return
      worker.current?.terminate()
      worker.current = null
      run(archive.current.entry, archive.audit ?? undefined)
        .then(finish)
        .catch(() => {
          if (token === active.current) {
            wait(false)
            tell('計算を完了できません。入力形式を確認してください。')
          }
        })
    }
    if (directFile) fallback()
    else
      try {
        const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
        worker.current = w
        w.onmessage = ({ data }) => {
          if (w !== worker.current || data.job !== job) return
          if (data.error) {
            wait(false)
            tell('計算を完了できません。入力形式を確認してください。')
            return
          }
          finish(data.result)
        }
        w.onerror = (e) => {
          e.preventDefault()
          if (w === worker.current) fallback()
        }
        w.postMessage({ entry: archive.current.entry, job, prior: archive.audit ?? undefined })
      } catch {
        fallback()
      }
    return () => {
      active.current++
      worker.current?.terminate()
      worker.current = null
    }
  }, [archive, job])
  useEffect(() => {
    if (z && focusAfterRun.current) {
      document.getElementById(focusAfterRun.current)?.focus()
      focusAfterRun.current = ''
    }
  }, [z])
  function go(k: number) {
    focusAfterRun.current = ''
    nav(k)
    requestAnimationFrame(() => document.getElementById('screen-title')?.focus({ preventScroll: true }))
    window.scrollTo(0, 0)
  }
  function open(a: Archive, k = 3) {
    if (
      archive &&
      a !== archive &&
      !confirm('現在の作業を切り替えます。未保存の内容は失われます。続けますか？')
    )
      return
    history.pushState({}, '')
    save(a)
    reflect(a.reflection || '')
    tell('')
    go(k)
  }
  function start(j: number) {
    open(
      { current: snap(j < 0 ? blank() : demo(j), '開始'), history: [], version: 'MC2' },
      j < 0 ? 0 : 3,
    )
  }
  function change(x: Entry, reason: string, k = step) {
    if (!archive || !p) return
    const changedScope =
      !identical(p.inquiry.scope, x.p.inquiry.scope) ||
      !identical(p.inquiry.otherScope, x.p.inquiry.otherScope)
    const next = { ...x, p: { ...x.p, revision: p.revision + 1 } }
    if (
      p.datasets.length &&
      (changedScope ||
        !identical(p.plan, x.p.plan) ||
        !identical(p.inquiry, x.p.inquiry) ||
        (p.datasets !== x.p.datasets && !identical(p.datasets, x.p.datasets)))
    )
      next.settings = { ...x.settings, checks: [], approved: false, trial: undefined }
    const previous = { ...archive.current, reflection }
    reflect(reason === '前版を復元' ? archive.history.at(-1)?.reflection || '' : '')
    save({ current: snap(next, reason), history: [...archive.history, previous], version: 'MC2' })
    tell('')
    if (step !== k) go(k)
  }
  function pack(): Archive {
    const rejected = z?.reason.includes('E_CERTIFICATE') || !z
    return {
      ...archive!,
      reflection,
      audit: rejected ? archive?.audit : z.audit,
      inputHash: rejected ? archive?.inputHash : z.inputHash,
      record: z
        ? {
            engine: '2.0.0',
            at: stamp(),
            feasibility: z.feasibility,
            selected: z.selected,
            cut: z.cut,
            core: z.core,
          }
        : undefined,
    }
  }
  async function local() {
    try {
      await database('add', stamp() + '　' + p!.id.slice(0, 12) + ' 版' + p!.revision, pack())
      tell('この端末に保存しました')
      refresh()
    } catch {
      tell('保存できません。JSONに退避してください')
    }
  }
  function output(type: string) {
    try {
      if (!confirm('入力データ・宣言を含むJSONを端末に保存します。個人情報と利用条件を確認しましたか？'))
        return
      download(
        type === 'v1' ? p : type === 'full' ? pack() : { ...pack(), history: [] },
        'Meaning-' + type + '-r' + p!.revision,
      )
    } catch (e) {
      tell(
        e instanceof SyntaxError
          ? 'JSONの形式を確認してください'
          : e instanceof Error
            ? e.message
            : '入力を確認してください',
      )
    }
  }
  const badges = z && !!p?.datasets.length && (
    <div className="badges" role="status">
      <span className={z.feasibility}>問い　{labels[z.feasibility]}</span>
      <span className={z.selected.state}>計画　{labels[z.selected.state]}</span>
      <span
        className={
          z.audit?.certificate.result.status === 'REFUTED'
            ? 'F'
            : z.audit?.certificate.result.status === 'ROBUST'
              ? 'T'
              : 'neutral'
        }
      >
        結論　{z.audit?.conditional ? '仮定下・' : ''}
        {entry?.settings.mode === 'none' || kind(p!.inquiry) !== 'rate'
          ? '監査未選択'
          : status(z.audit?.certificate.result.status || '')}
      </span>
    </div>
  )
  function work() {
    if (!p || !entry || !archive || !current) return
    const i = p.inquiry,
      sel = z?.selected,
      plan = p.plan,
      note = step === 4
    const unit = kind(i) === 'total' ? '' : i.kind === 'comparison' ? ' pp' : '%'
    const plans = z?.candidates.filter((c) => c.state === 'T')
    const tables = p.datasets.map((d) => <Table key={d.id} d={d} />)
    const groups = new Map<string, NonNullable<typeof sel>['issues']>()
    for (const issue of sel?.issues || []) {
      const key = issue.ruleId + issue.code
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key)!.push(issue)
    }
    const destination = (d: NonNullable<typeof sel>['issues'][number]) =>
      d.ruleId === 'R10' ? 0 : d.ruleId === 'R08' || d.code === 'E_JOIN_FANOUT' ? 2 : 1
    const targets = [...new Set([...groups.values()].map((items) => destination(items[0])))]
    const describe = (b: NonNullable<typeof plan>['primary']) => {
      const d = p.datasets.find((d) => d.id === b.dataset)
      const label = (id: string) => d?.columns.find((c) => c.id === id)?.label || ja(id)
      return (
        (d?.title || '未指定の表') +
        ' ／ ' +
        label(b.numeratorColumn) +
        (b.denominatorColumn ? ' ÷ ' + label(b.denominatorColumn) : '')
      )
    }
    const canvas = z && (
      <Canvas
        key={p.revision}
        note={note}
        entry={entry}
        z={z}
        change={(v, r) => {
          focusAfterRun.current =
            v.approved !== undefined && !v.mode ? 'verdict' : document.activeElement?.id || ''
          change({ ...entry, settings: { ...entry.settings, ...v } }, r)
        }}
      />
    )
    return (
      <>
        <div className="topline">
          <small>
            {p.datasets.length && p.datasets.every((d) => d.source.kind === 'synthetic')
              ? '設計用合成例'
              : p.datasets.some((d) => d.source.kind === 'synthetic')
                ? '合成例を含む探究'
                : '自分の探究'}
            　／　版 {p.revision}
          </small>
          <div className="tools">
            <button
              disabled={!archive.history.length}
              onClick={() => change(archive.history.at(-1)!.entry, '前版を復元')}
            >
              前版を復元
            </button>
            <button onClick={local}>端末に保存</button>
          </div>
        </div>
        <nav>
          {steps.map((name, j) => (
            <button key={j} aria-current={step === j ? 'step' : undefined} onClick={() => go(j)}>
              {j + 1}　{name}
            </button>
          ))}
        </nav>
        <h2 id="screen-title" tabIndex={-1}>
          {note ? '探究ノート ｜ ' : ''}
          {!p.datasets.length ? (step === 0 ? '探究の問いを決める' : 'データの準備') : question(i)}
        </h2>
        {busy ? (
          <p role="status">
            検査中…{' '}
            <button
              onClick={() => {
                active.current++
                worker.current?.terminate()
                worker.current = null
                wait(false)
                tell('検査を中断しました。再検査してください。')
              }}
            >
              中断
            </button>
          </p>
        ) : !p.datasets.length ? (
          <p className="neutral">
            {step === 0
              ? 'まず問いの種類と調べる量を決めます。範囲は表の登録時に指定できます。'
              : '表を登録すると、問いと計画の検査が始まります。'}
          </p>
        ) : (
          badges || <button onClick={() => retry(job + 1)}>再検査</button>
        )}
        {plan?.secondary && plan.primary.dataset === plan.secondary.dataset && i.otherScope && (
          <OutsideGroups
            groups={p.datasets.find((d) => d.id === plan.primary.dataset)?.scope.geo.ids || []}
            selected={[...i.scope.geo.ids, ...i.otherScope.geo.ids]}
          />
        )}
        <div className="desk">
          <article>
            {note && sel && (
              <section className="notebook">
                <small>探究ノート　／　版 {p.revision}</small>
                <h2>{claim(entry)}</h2>
                <p>
                  {entry.settings.mode === 'none'
                    ? '計画の検査結果と元の表を記録します。'
                    : z?.audit
                      ? '下の判定は確認した前提に限ります。'
                      : '結論は未確認です。「検証・結論」で前提と計画を確認してください。'}
                </p>
                <label>
                  自分の考察（予想・結果の違い、次に確かめたいこと）
                  <textarea rows={3} value={reflection} onChange={(e) => reflect(e.target.value)} />
                </label>
                {reflection && <p className="paper">{reflection}</p>}
                <div className="tools">
                  <button className="primary" onClick={() => window.print()}>
                    印刷・PDF保存
                  </button>
                  <button onClick={() => output('full')}>履歴・証拠付きJSON</button>
                  <button onClick={() => go(3)}>検証・結論に戻る</button>
                </div>
              </section>
            )}
            {step === 0 && (
              <InquiryForm
                key={p.revision}
                entry={entry}
                apply={(x, r) => change(x, r, p.datasets.length ? 2 : 1)}
              />
            )}
            {step === 1 && (
              <>
                <Importer key={p.revision} entry={entry} apply={(x, r) => change(x, r, 2)} />
                {tables}
                {!!p.datasets.length && (
                  <Contracts key={p.revision} entry={entry} apply={(x, r) => change(x, r, 2)} />
                )}
              </>
            )}
            {!p.datasets.length && step > 1 && (
              <section>
                <h2>表を登録しましょう</h2>
                <button className="primary" onClick={() => go(1)}>
                  データへ →
                </button>
              </section>
            )}
            {!!p.datasets.length && step === 2 && z && (
              <section>
                <h2>計画を選ぶ</h2>
                <p>
                  {z.candidates.length}候補を検査（{z.cut ? '打切り' : '列挙完了'}） ／ 成立{' '}
                  {plans?.length} 件
                </p>
                {plan && (
                  <>
                    <p>
                      {describe(plan.primary)} → 範囲抽出 →{' '}
                      {plan.primary.joinMode === 'none' ? '結合なし' : ja(plan.primary.joinMode)} →{' '}
                      {methods[plan.primary.method]} {plan.secondary && ' → 2条件の差'}
                    </p>
                    <label>
                      草案の集計方法
                      <select
                        value={plan.primary.method}
                        onChange={(e) => {
                          const x = structuredClone(entry)
                          for (const b of [x.p.plan!.primary, x.p.plan!.secondary])
                            if (b) b.method = e.target.value as typeof b.method
                          change(x, '草案の方式を変更')
                        }}
                      >
                        {Object.entries(methods).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </label>
                    {!plan.secondary && p.datasets.length > 1 && (
                      <JoinEditor key={p.revision} entry={entry} apply={(x, r) => change(x, r, 3)} />
                    )}
                    <details>
                      <summary>選択中の計画と列</summary>
                      <pre>{JSON.stringify(plan, null, 2)}</pre>
                    </details>
                  </>
                )}
                <details>
                  <summary>別の計画を選ぶ（{z.candidates.length}件）</summary>
                  {z.candidates.map((c) => (
                    <p key={c.plan.id}>
                      <button
                        onClick={() =>
                          change(
                            { ...entry, p: { ...p, plan: c.plan } },
                            '計画を選択 ' + describe(c.plan.primary),
                            3,
                          )
                        }
                      >
                        {labels[c.state]}　{describe(c.plan.primary)}{' '}
                        {c.plan.secondary && ' − ' + describe(c.plan.secondary)}　
                        {methods[c.plan.primary.method]}
                      </button>
                    </p>
                  ))}
                </details>
                {sel?.state !== 'T' && (
                  <p>
                    検査の根拠を確認してください。分子の欠測だけが残る場合は、前提を確認して範囲を調べられます。
                  </p>
                )}
                <button className="primary" onClick={() => go(3)}>
                  この計画を検証する →
                </button>
              </section>
            )}
            {!!p.datasets.length && step >= 3 && sel && (
              <>
                {(sel.state !== 'T' || entry.settings.mode === 'none' || note) && (
                  <section>
                    <h2>{sel.state === 'T' ? '検査済みの観測結果' : '草案 ｜ 結論には使えません'}</h2>
                    <div className="duo">
                      <div>
                        {i.otherScope
                          ? i.scope.geo.ids.join('・') +
                            ' − ' +
                            i.otherScope.geo.ids.join('・') +
                            ' の差'
                          : plan && methods[plan.primary.method]}
                        <strong>{fmt(sel.draft, unit)}</strong>
                      </div>
                      <div>
                        問いから独立集計<strong>{fmt(sel.expected, unit)}</strong>
                      </div>
                    </div>
                    {plan && (
                      <p>
                        {describe(plan.primary)} ／ {methods[plan.primary.method]} ／{' '}
                        {ja(plan.primary.joinMode)}
                      </p>
                    )}
                    <details>
                      <summary>正確な分数</summary>計画 {sel.draft || '未確認'} ／ 独立集計{' '}
                      {sel.expected || '未確認'}
                    </details>
                    {sel.issues.some((v) => v.code === 'E_JOIN_FANOUT') && plan && (
                      <p>
                        値の重複を除いた場合の草案　{distinctDraft(entry)}
                        。同じ値の別の親をまとめてしまうため、親キーで区別します。
                      </p>
                    )}
                  </section>
                )}
                {kind(i) === 'rate' ? (
                  canvas
                ) : (
                  <p className="neutral">ここでは計算方法を検査します。割合の結論監査は対象外です。</p>
                )}
                {!note &&
                  entry.settings.mode === 'equivalence' &&
                  p.datasets.length === 1 &&
                  p.datasets[0].source.kind === 'synthetic' &&
                  p.datasets[0].rows.length > 0 &&
                  p.datasets[0].rows.every((r) => r.values.n && r.values.k) && (
                    <button
                      onClick={() => {
                        const x = structuredClone(entry),
                          rows = x.p.datasets[0].rows
                        if (rows.every((r) => r.values.n && r.values.k)) {
                          const max = String(rows.reduce((v, r) => Math.max(v, Number(r.values.n)), 0))
                          for (const row of rows) row.values.n = max
                          x.p.datasets[0].title = '仮想実験・等分母'
                          change(x, '合成例の分母を最大値に揃えた別の版')
                        }
                      }}
                    >
                      合成例で等分母を試す（別の版）
                    </button>
                  )}
                {tables}
                {note && (
                  <section>
                    <h2>結論と変更の記録</h2>
                    <p>{i.note}</p>
                    <p>
                      対象 {i.numerator.population} ／ 定義 {i.numerator.definitionRevision} ／ 単位{' '}
                      {ja(i.numerator.unit)} ／ 分母 {i.denominator?.population || 'なし'}
                    </p>
                    <p>
                      問いと表の意味は宣言に基づきます。未確認項目があれば、元の資料を再確認してください。
                    </p>
                    {entry.settings.trial !== undefined && (
                      <p>
                        記録した仮想例 ｜{' '}
                        {entry.settings.mode === 'composition'
                          ? '最初の層の構成比 ' + entry.settings.trial + '%'
                          : '未確認のうち成功 ' + entry.settings.trial + ' 人'}
                      </p>
                    )}
                    <p>宣言の範囲のみ。因果・有意差は判定対象外。率は小数第2位まで表示。</p>
                    <h3>変更の履歴</h3>
                    {[...archive.history, current].map((h, k) => (
                      <p key={k}>
                        版 {h.entry.p.revision}　{h.reason}
                        {(k === 0 ||
                          !identical(archive.history[k - 1]?.entry.p.inquiry, h.entry.p.inquiry)) &&
                          ' ｜ ' + question(h.entry.p.inquiry)}
                        {h.entry.settings.mode !== 'none' &&
                          (!k || claim(archive.history[k - 1].entry) !== claim(h.entry)) &&
                          ' ｜ ' + claim(h.entry)}
                        {h.reflection && <span className="past">当時の考察 ｜ {h.reflection}</span>}
                      </p>
                    ))}
                    <small>{new Date(current.date).toLocaleString('ja-JP')} ／ 2.0.0</small>
                    <div className="tools">
                      <button onClick={() => output('current')}>履歴なしJSON</button>
                      <button onClick={() => output('v1')}>入力のみ v1</button>
                    </div>
                  </section>
                )}
              </>
            )}
          </article>
          <aside>
            {!p.datasets.length && step === 0 && (
              <section>
                <h3>用意するもの</h3>
                <p>群、成功数、対象総数をまとめた表。学年などの層や、未確認数も使えます。</p>
                <small>CSV・TSV ／ UTF-8・Shift_JIS ／ 合計25 MiBまで</small>
              </section>
            )}
            {!!p.datasets.length && z && sel && (
              <section>
                <small>検査の根拠</small>
                <h3>
                  {z.feasibility === 'F'
                    ? '現在の表と対応範囲では成立しません'
                    : z.feasibility === 'U'
                      ? '確認が必要です'
                      : 'この問いに答える計画があります'}
                </h3>
                {[...groups.entries()].map(([key, items]) => {
                  const d = items[0],
                    refs = [...new Set(items.flatMap((v) => v.refs))]
                  const help = d.code === 'U_META' ? missing[d.ruleId] : hints[d.code]
                  return (
                    <div key={key} className={d.state} data-issue={key}>
                      <b>{help || '問いと列の定義を照合してください。'}</b>
                      {items.length > 1 && <small>（{items.length}件）</small>}
                      {refs.length > 0 && (
                        <p>
                          該当行　
                          {refs
                            .slice(0, 4)
                            .map((v) =>
                              v.replace(
                                /^(participation|schools|cities)-/,
                                (_, id) =>
                                  (
                                    ({
                                      participation: '参加表',
                                      schools: '学校',
                                      cities: '市',
                                    }) as Record<string, string>
                                  )[id] + ' ',
                              ),
                            )
                            .join('、')}
                          {refs.length > 4 && ' ほか'}
                        </p>
                      )}
                    </div>
                  )
                })}
                {targets.map((to) => (
                  <button
                    key={to}
                    onClick={() => {
                      go(to)
                      if (to === 1)
                        requestAnimationFrame(() => document.getElementById('contracts')?.focus())
                    }}
                  >
                    {['問いを見直す', '表の宣言を見直す', '計画を見直す'][to]}
                  </button>
                ))}
                {sel.state === 'T' && (
                  <p>
                    宣言された対象・時点・単位・区画・集計方法と独立計算を照合しました。出典の真偽や偏りは保証しません。
                  </p>
                )}

                {sel.state !== 'T' &&
                  plans?.map((c) => (
                    <button
                      key={c.plan.id}
                      onClick={() =>
                        change({ ...entry, p: { ...p, plan: c.plan } }, '成立する計画に修正', 3)
                      }
                    >
                      適合案を採用　{describe(c.plan.primary)} ／ {methods[c.plan.primary.method]}
                    </button>
                  ))}
                {z.options.map((o, j) => (
                  <div key={j}>
                    <details>
                      <summary>変更内容を確認</summary>
                      <pre>{JSON.stringify({ 元: i, 候補: o.inquiry, 距離: o.cost }, null, 2)}</pre>
                    </details>
                    <p>
                      {o.changes.map((k) => axisNames[k as keyof typeof axisNames]).join('・')}を変更 →{' '}
                      {question(o.inquiry)}
                    </p>
                    {o.plan ? (
                      <button
                        onClick={() => {
                          if (confirm('変更後の問いを別の版にしますか？'))
                            change(
                              { ...entry, p: { ...p, inquiry: o.inquiry, plan: o.plan } },
                              '変更承認 ' + o.changes.join(','),
                              3,
                            )
                        }}
                      >
                        変更を承認する
                      </button>
                    ) : (
                      '追加確認が必要'
                    )}
                  </div>
                ))}
                {z.limited && <p>変更探索は4096件で打切り</p>}
                {z.feasibility === 'F' && !z.options.length && (
                  <p>候補なし。問いのロックと表を確認してください。</p>
                )}
                <details>
                  <summary>診断の詳細</summary>
                  {z.core.length > 0 && <p>全候補を除外する制約　{z.core.join('、')}</p>}
                  <pre>{JSON.stringify(sel.issues, null, 2)}</pre>
                  <pre>{JSON.stringify(z.diagnostics, null, 2)}</pre>
                </details>
                <details>
                  <summary>候補ごとの除外理由</summary>
                  {z.candidates.map((c) => (
                    <p key={c.plan.id}>
                      {c.plan.id} {c.state} {c.failures.join('、')}
                    </p>
                  ))}
                </details>
                <details>
                  <summary>計算に使った行ID</summary>
                  {sel.refs.join('、')}
                </details>
                {step !== 0 && <button onClick={() => go(0)}>問い・ロックを編集</button>}
                {step !== 2 && !targets.includes(2) && <button onClick={() => go(2)}>計画を確認</button>}
                {step === 3 && (
                  <button className="primary" onClick={() => go(4)}>
                    探究ノートへ →
                  </button>
                )}
              </section>
            )}
          </aside>
        </div>
      </>
    )
  }
  return (
    <>
      <header>
        <div>
          <button className="logo" onClick={() => go(-1)}>
            <span>∑</span> Meaning Compiler
          </button>
          <small>
            {directFile ? '● 単一HTML版・端末内で処理' : offline ? '● オフライン対応' : '端末内で処理'}
          </small>
        </div>
      </header>
      <main>
        {update && (
          <p className="neutral">
            新版があります。作業を保存してから更新してください。
            <button
              onClick={() => {
                if (!confirm('保存していない作業は失われます。再読み込みしますか？')) return
                navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), {
                  once: true,
                })
                if (update.state === 'activated' || update.state === 'redundant') location.reload()
                else update.postMessage('activate')
              }}
            >
              新版を読み込む
            </button>
          </p>
        )}
        {!isSecureContext && !directFile && (
          <p className="U">
            このHTTP接続は暗号化されていません。オフラインで再起動するには単一HTML版をお使いください。
          </p>
        )}

        {z?.reason.includes('E_CERTIFICATE') && (
          <p className="U" role="alert">
            証拠の不一致のため結論は未確認です。元のファイルを確認してください。
          </p>
        )}
        {msg && (
          <p className="U" role="alert">
            {msg}
          </p>
        )}
        {step < 0 ? (
          <>
            {archive && <button onClick={() => go(3)}>作業に戻る</button>}
            <Home start={start} />
            <section>
              <h2>プロジェクトを読み込む</h2>
              <label>
                保存した JSON
                <input
                  type="file"
                  accept=".json"
                  onChange={async (e) => {
                    const f = e.target.files?.[0]
                    if (!f) return
                    try {
                      if (f.size > maxBytes) throw Error('25 MiB 上限')
                      open(restore(JSON.parse(await f.text())))
                    } catch (e) {
                      tell(
                        e instanceof SyntaxError
                          ? 'JSONの形式を確認してください'
                          : e instanceof Error
                            ? e.message
                            : '入力を確認してください',
                      )
                      window.scrollTo(0, 0)
                    }
                  }}
                />
              </label>
              {keys.map((k) => (
                <p key={k}>
                  <button
                    onClick={async () => {
                      try {
                        open(restore(await database('get', k)))
                      } catch (e) {
                        tell(
                          e instanceof SyntaxError
                            ? 'JSONの形式を確認してください'
                            : e instanceof Error
                              ? e.message
                              : '入力を確認してください',
                        )
                      }
                    }}
                  >
                    {k}
                  </button>
                  <button
                    onClick={async () => {
                      if (confirm('この保存版を端末から削除しますか？')) {
                        await database('delete', k)
                        refresh()
                      }
                    }}
                  >
                    削除
                  </button>
                </p>
              ))}
            </section>
          </>
        ) : (
          work()
        )}
        <footer>
          <details>
            <summary>使い方・プライバシー・制限</summary>
            <p>
              情報Ⅰのデータ分析を、問い → 表の定義 → 計画 → 検証 →
              記録の順で試せます。粒度は1行の単位、分母は割合の基準、ppは百分率どうしの差です。未確認は0ではありません。
            </p>
            <p>
              処理は端末内。端末保存はこのブラウザの IndexedDB
              を使用し、ホームから版ごとに削除できます。閉じる前に保存してください。JSONにも入力値が含まれます。単一HTML版、または「オフライン対応」と表示されたWeb版は通信を切っても再起動できます。
            </p>
          </details>
          意味コンパイラ　／　2.0.0
        </footer>
      </main>
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)

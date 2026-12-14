import { useState } from 'react'
import { assumptions, type Run } from './run'
import type { Entry, Settings } from './data'
import { q, fmt, sub, mul, add, pair, sign, cmp } from './math'
export const labels = { T: '契約内で成立', F: '矛盾あり', U: '未確認' }
export const modes = {
  none: '監査を選ぶ',
  composition: '構成比と逆転',
  bounded_outcome: '欠測・閾値',
  equivalence: '計算方法の一致',
}
const operators = { gt: '>', ge: '≥', lt: '<', le: '≤', eq: '=', ne: '≠' }
export const status = (s: string) =>
  ({
    ROBUST: '確かに言える',
    REFUTED: '主張は成立しません',
    SENSITIVE: '場合によって結論が変わる',
    UNKNOWN: '情報不足',
  })[s] || '情報不足'
const complement = { gt: 'le', lt: 'ge', ge: 'lt', le: 'gt', eq: 'ne', ne: 'eq' } as const
const percent = (x: string) => {
  const [a, b] = pair(x)
  return Number((a * 1000000n) / b) / 10000 + '%'
}
const colors = ['#225dae', '#0b766e', '#a2540e', '#6851a2']
export function claim({ p, settings: s }: Entry, negate = false) {
  const i = p.inquiry,
    a = i.scope.geo.ids.join('・'),
    b = i.otherScope?.geo.ids.join('・') || s.threshold + '%'
  const selected = s.mode === 'composition' && !s.checks && s.confirmed !== undefined ? 'lt' : s.operator
  const op = negate ? complement[selected] : selected
  if (s.mode === 'composition') {
    const [left, right] = op.startsWith('l') ? [b, a] : [a, b]
    return (
      (s.approved ? 'どの共通の構成比でも' : '全体では') +
      left +
      ' の割合は ' +
      right +
      (op.endsWith('e') ? ' 以上（同率を含む）' : ' より高い')
    )
  }
  if (s.mode === 'bounded_outcome')
    return (
      a +
      ' の割合 ' +
      operators[op] +
      ' ' +
      b +
      (i.otherScope ? ' の割合' : '') +
      (['le', 'ge'].includes(op) ? '（同率を含む）' : '')
    )
  if (s.mode === 'equivalence')
    return negate
      ? '各区画の割合の平均と全体率が一致しない成功数の組があります。'
      : '各区画の割合の平均と全体率はいつも同じになる'
  return '計算方法の検査'
}
export function refutation(entry: Entry, z: Run) {
  const r = z.audit?.certificate.result
  if (r?.status !== 'REFUTED') return ''
  let extra = ''
  if (r.kind === 'composition') {
    const [lo, hi] = r.common
      ? r.range.map(sign)
      : [cmp(r.overall[0], r.overall[1]), cmp(r.overall[0], r.overall[1])]
    if (lo === 0 && hi === 0)
      extra = r.common ? '各層で同率のため、どの共通の構成比でも同率です。' : '全体では同率です。'
    else if ((lo > 0 || hi < 0) && ['lt', 'gt'].includes(entry.settings.operator))
      extra =
        'さらに、' +
        claim({ ...entry, settings: { ...entry.settings, operator: lo > 0 ? 'gt' : 'lt' } }) +
        'ことも確かです。'
  }
  return '確かに言えること ｜ ' + claim(entry, true) + '　' + extra
}
export function Canvas({
  entry,
  z,
  change,
  note = false,
}: {
  entry: Entry
  z: Run
  note?: boolean
  change: (v: Partial<Settings>, reason: string) => void
}) {
  const [slider, set] = useState(
    entry.settings.trial ?? (entry.settings.mode === 'composition' ? 50 : 0),
  )
  const retain = (
    <button onClick={() => change({ trial: slider }, '仮想例を記録（観測表は不変）')}>
      仮想例をノートに記録
    </button>
  )
  const { settings: s, p } = entry,
    i = p.inquiry
  const a = i.scope.geo.ids.join('・'),
    b = i.otherScope?.geo.ids.join('・') || '閾値'
  const r = z.audit?.certificate.result,
    m = z.audit?.a.model
  const names = [a, b]
  const duo = (values: string[], tags = names) => (
    <div className="duo">
      {values.map((v, j) => (
        <div key={j}>
          <b>{tags[j]}</b>
          <strong>{fmt(v)}</strong>
        </div>
      ))}
    </div>
  )
  function body() {
    if (!r || !m)
      return s.mode === 'none' ? null : (
        <p>{z.reason.includes('E_CERTIFICATE') ? '保存された証拠と一致しません。' : z.reason}</p>
      )
    if (r.kind === 'composition' && m.kind === 'composition') {
      const map = new Map(m.strata.map((x) => [x.id, x]))
      const weight = q(slider, 100)
      const trial = ['a', 'b'].map((key) => {
        const k = key as 'a' | 'b'
        return r.strata.length === 2
          ? add(mul(r.strata[0][k], weight), mul(r.strata[1][k], q(100 - slider, 100)))
          : q(0)
      })
      return (
        <>
          <h3>観測範囲の全体率</h3>
          {duo(r.overall)}
          <h3>
            {r.reversal ? '全体とすべての層で、大小が逆転' : 'すべての層での厳密な逆転はありません'}
          </h3>
          <div className="scroll" tabIndex={0} role="region" aria-label="層別の比較表">
            <table>
              <thead>
                <tr>
                  <th>層</th>
                  <th>{a}</th>
                  <th>{b}</th>
                  <th>差（左 − 右）</th>
                  {r.common && <th>共通比</th>}
                </tr>
              </thead>
              <tbody>
                {r.strata.map((t) => {
                  const v = map.get(t.id)!
                  return (
                    <tr key={t.id}>
                      <th>{t.id}</th>
                      <td>
                        {v.left.k}/{v.left.n}　{fmt(t.a)}
                      </td>
                      <td>
                        {v.right.k}/{v.right.n}　{fmt(t.b)}
                      </td>
                      <td>{fmt(t.d, ' pp')}</td>
                      {t.w && <td>{fmt(t.w)}</td>}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <h3>各群で、層ごとの人数の比が違う？</h3>
          {(['wa', 'wb'] as const).map((key, j) => (
            <div key={key}>
              <b>{names[j]}</b>　
              {r.strata.map((t, k) => (
                <span key={t.id} className="legend">
                  <i style={{ background: colors[k % 4] }} />
                  <b>#{k + 1}</b>「{t.id}」 {fmt(t[key])}
                </span>
              ))}
              <div className="stack">
                {r.strata.map((t, k) => (
                  <span
                    key={t.id}
                    style={{
                      background: colors[k % 4],
                      width: percent(t[key]),
                    }}
                    title={'#' + (k + 1) + '「' + t.id + '」 ' + fmt(t[key])}
                    aria-hidden="true"
                  >
                    <b>#{k + 1}</b>
                    <span className="bar-text">
                      「{t.id}」 {fmt(t[key])}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          ))}
          <p>全体率には各群の人数構成が反映されます。層を揃えると、別の問いに答えます。</p>
          {!note && (
            <button
              className="primary"
              onClick={() =>
                change(
                  { approved: !s.approved, trial: undefined },
                  s.approved ? '観測範囲に戻す' : '層の比を共通にして比較',
                )
              }
            >
              {s.approved ? '全体の問いに戻す' : '層を揃えた問いを承認して比べる'}
            </button>
          )}
          {r.common && (
            <div className="hyp">
              <h3>仮想比較 ｜ 両群の合算人数を重みにする</h3>
              {duo(r.common)}
              <p>
                共通の重みなら、差は各層の差の間に収まります。
                {r.range.map((v) => fmt(v, ' pp')).join(' 〜 ')}
              </p>
              {!note && r.strata.length === 2 && (
                <label>
                  仮想の {r.strata[0].id} 比率　{slider}%
                  <input
                    type="range"
                    aria-valuetext={slider + '%'}
                    value={slider}
                    onChange={(e) => set(+e.target.value)}
                  />
                  {a} {fmt(trial[0])} ／ {b} {fmt(trial[1])}　差 {fmt(sub(trial[0], trial[1]), ' pp')}
                </label>
              )}
              {!note && r.strata.length === 2 && retain}
            </div>
          )}
        </>
      )
    }
    if (r.kind === 'bounded_outcome' && m.kind === 'bounded_outcome') {
      const l = m.left,
        y = m.right
      const [n, d] = pair(mul(q(l.n), r.right[0]))
      const needed = n / d + 1n - BigInt(l.k)
      const fixed = r.right[0] === r.right[1]
      const trial = q(l.k + slider, l.n)
      return (
        <>
          <h3>全体率の可能範囲</h3>
          {!!l.u && l.k + l.f > 0 && (
            <p>
              {a} の回答者だけの成功率は {fmt(q(l.k, l.k + l.f))}。全体率は未確認です。
            </p>
          )}
          {[l, y].map((v, j) => {
            const [lo, hi] = j ? r.right : r.left
            return (
              <div key={j}>
                <b>
                  {names[j]}　{fmt(lo)} 〜 {fmt(hi)}
                </b>
                {'k' in v && (
                  <p>
                    成功 {v.k} ／ 失敗 {v.f} ／ 未確認 {v.u}　総数 {v.n}
                  </p>
                )}
                <div className="line">
                  <span style={{ left: percent(lo), width: percent(sub(hi, lo)) }} />
                  {fixed && <i style={{ left: percent(r.right[0]) }} />}
                </div>
                <div className="ends">
                  <small>0%</small>
                  <small>100%</small>
                </div>
              </div>
            )
          })}
          <h3>
            差の下限と上限　{fmt(r.min.value, ' pp')} 〜 {fmt(r.max.value, ' pp')}
          </h3>
          {!l.u && !('k' in y && y.u) ? (
            <p>欠測はありません。観測値だけで判定できます。</p>
          ) : (
            <div className="hyp">
              仮想例 ｜ 未確認のうち成功した人数
              {[r.min, r.max].map((v, j) => (
                <p key={j}>
                  {a} {v.assignment[l.variableId]}人　
                  {'k' in y && b + ' ' + v.assignment[y.variableId] + '人'} → 差 {fmt(v.value, ' pp')}
                </p>
              ))}
              {!note && !!l.u && (
                <label>
                  {a} の成功を {slider} 人と仮定 → {fmt(trial)}
                  <input
                    type="range"
                    aria-valuetext={slider + ' 人'}
                    max={l.u}
                    value={slider}
                    onChange={(e) => set(+e.target.value)}
                  />
                </label>
              )}
              {fixed && !!l.u && n % d === 0n && needed >= 1n && needed <= BigInt(l.u) + 1n && (
                <p>同率になるのは {String(needed - 1n)} 人のとき。</p>
              )}
              {fixed && m.operator === 'gt' && needed > 0n && needed <= BigInt(l.u) && (
                <p>未確認のうち少なくとも {String(needed)} 人の成功を確認できれば、上回ると言えます。</p>
              )}
              {!note && !!l.u && retain}
              <small>
                仮想例は未確認の人の実際の状態を示しません。未確認者の参加状態を調べましょう。
              </small>
            </div>
          )}
          {r.checked > 0 && (
            <p>
              整数の組を {r.size} 通り中 {r.checked} 通り検査（上限4096）。
              {r.status === 'UNKNOWN' && '打切りのため未確認です。'}
            </p>
          )}
        </>
      )
    }
    if (r.kind === 'equivalence' && m.kind === 'equivalence') {
      const tags = ['各割合の平均', '全体率']
      return (
        <>
          <h3>いまの観測値 ｜ {r.observed[0] === r.observed[1] ? '一致' : '不一致'}</h3>
          {duo(r.observed, tags)}
          {r.example && r.values ? (
            <div className="hyp">
              <h3>合成反例 ｜ 成功数だけを変えると？</h3>
              {m.groups.map((g) => (
                <p key={g.id}>
                  {g.id}　{g.k}/{g.n} →{' '}
                  <b>
                    {r.example![g.id]}/{g.n}
                  </b>{' '}
                  {r.example![g.id] !== g.k && '（変更）'}
                </p>
              ))}
              {duo(r.values, tags)}差 {fmt(sub(r.values[0], r.values[1]), ' pp')}
              。元の表は変更していません。
            </div>
          ) : (
            <p>この固定分母の範囲で、すべての成功数で値が一致します。</p>
          )}
          <p>区画を同じ重さで扱うか、人を同じ重さで扱うか。値が一致しても、問いの意味は別です。</p>
        </>
      )
    }
  }
  return (
    <section>
      {s.mode !== 'none' && !r && !note && p.datasets.every((d) => d.source.kind === 'synthetic') && (
        <p className="neutral">
          合成例です。下の表を見て、教材の設定として使う前提を一つずつ確認しましょう。外すと判定を保留します。
        </p>
      )}
      <small>{s.mode === 'none' ? '計画を見直す' : '私はこの結果から…'}</small>
      <h2>{claim(entry)}</h2>
      {!note && (
        <div className="tools">
          <label>
            結論カード
            <select
              id="audit-mode"
              value={s.mode}
              onChange={(e) =>
                change(
                  {
                    mode: e.target.value as Settings['mode'],
                    checks: [],
                    operator:
                      e.target.value === 'composition' && z.selected.draft && sign(z.selected.draft) < 0
                        ? 'lt'
                        : 'gt',
                    approved: false,
                    trial: undefined,
                  },
                  '監査方法を変更',
                )
              }
            >
              {Object.entries(modes)
                .filter(
                  ([k]) =>
                    k === 'none' ||
                    (i.kind === 'comparison' ? k !== 'equivalence' : k !== 'composition'),
                )
                .map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
            </select>
          </label>
          {s.mode === 'composition' && (
            <label>
              比較方向
              <select
                id="direction"
                value={!s.checks && s.confirmed !== undefined ? 'lt' : s.operator}
                onChange={(e) =>
                  change(
                    { operator: e.target.value as Settings['operator'], checks: s.checks || [] },
                    '比較方向を変更',
                  )
                }
              >
                {(['gt', 'lt', 'ge', 'le'] as const).map((op) => (
                  <option key={op} value={op}>
                    {op.startsWith('l') ? b : a} {op.endsWith('e') ? '≥' : '>'}{' '}
                    {op.startsWith('l') ? a : b}
                  </option>
                ))}
              </select>
            </label>
          )}
          {s.mode === 'bounded_outcome' && (
            <>
              <label>
                条件
                <select
                  id="bound-condition"
                  value={s.operator}
                  onChange={(e) =>
                    change({ operator: e.target.value as Settings['operator'] }, '比較条件を変更')
                  }
                >
                  {Object.entries(operators).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              {!i.otherScope && (
                <label>
                  閾値 %
                  <input
                    id="threshold"
                    defaultValue={s.threshold}
                    onBlur={(e) =>
                      e.target.value !== s.threshold &&
                      change({ threshold: e.target.value }, '閾値を変更')
                    }
                  />
                </label>
              )}
            </>
          )}
        </div>
      )}
      {s.mode === 'none' ? (
        <p className="neutral">ここでは計算方法を検査します。結論の監査は未選択です。</p>
      ) : (
        <>
          <fieldset className="assumptions">
            <legend>
              判定に必要な前提　{assumptions(s.mode).filter((_, j) => s.checks?.[j]).length} / 3
            </legend>
            {s.mode === 'bounded_outcome' && !r && (
              <small>未確認の人を成功とも失敗とも決めず、総数に含めて考えます。</small>
            )}
            {assumptions(s.mode).map((label, j) =>
              note ? (
                <p key={j}>
                  {s.checks?.[j] ? '確認済み' : '未確認'} ｜ {label}
                </p>
              ) : (
                <label key={j}>
                  <input
                    type="checkbox"
                    id={'assumption-' + j}
                    checked={!!s.checks?.[j]}
                    onChange={(e) => {
                      const checks = assumptions(s.mode).map((_, k) =>
                        k === j ? e.target.checked : !!s.checks?.[k],
                      )
                      change(
                        {
                          checks,
                          operator:
                            s.mode === 'composition' && !s.checks && s.confirmed !== undefined
                              ? 'lt'
                              : s.operator,
                        },
                        label + (checks[j] ? '（確認）' : '（確認を解除）'),
                      )
                    }}
                  />
                  {label}
                </label>
              ),
            )}
          </fieldset>
          <div
            id="verdict"
            tabIndex={-1}
            role="status"
            className={r?.status === 'ROBUST' ? 'T' : r?.status === 'REFUTED' ? 'F' : 'U'}
          >
            {z.audit?.conditional ? '観測結果は未確認 ｜ 仮定下で' : ''}
            {status(r?.status || '')}
            {r?.kind === 'composition' && (
              <p>
                {a} − {b} の差　
                {r.common
                  ? r.range[0] === r.range[1]
                    ? fmt(r.range[0], ' pp')
                    : r.range.map((v) => fmt(v, ' pp')).join(' 〜 ')
                  : fmt(sub(r.overall[0], r.overall[1]), ' pp')}
              </p>
            )}
            {r?.status === 'REFUTED' && <p>{refutation(entry, z)}</p>}
            {r?.status === 'SENSITIVE' && (
              <p>
                {s.mode === 'composition'
                  ? '層の比率しだいで主張の真偽が変わります。層別の差を見比べてください。'
                  : '未確認分の内訳によって主張の真偽が変わります。下限・上限を確認してください。'}
              </p>
            )}
          </div>
          {r && <small>差の単位 pp はパーセントポイント。判定には丸める前の分数を使います。</small>}
        </>
      )}
      {body()}
      {s.confirmed !== undefined && !s.checks && (
        <p>旧版の一括確認は引き継ぎません。個別に前提を確認してください。</p>
      )}
      <p>{z.audit?.limitations}</p>
      {s.mode === 'equivalence' && r && (
        <p>この全体率の問いに適合する方式は、区画の分子と分母をそれぞれ合計して割る方法です。</p>
      )}
      {z.audit && (
        <details>
          <summary>検算済みの証拠・正確な分数</summary>
          <pre>{JSON.stringify(z.audit, null, 2)}</pre>
        </details>
      )}
    </section>
  )
}

// 証拠（証明書）の改ざん検出：比較方向・承認・状態・余分なキー。攻撃者がハッシュを再計算できる場合も含む。
// 実行: npx tsx review/rc2/verifier_rc2.ts
import { blank, parseCSV, mapTable, suggest, participation, type Entry } from '../../src/data'
import { run } from '../../src/run'
import { verifyCertificate } from '../../src/verify'
import { hash } from '../../src/math'

const meta = {
  ...participation(),
  title: '改ざん検査用合成例',
  license: '合成',
  date: '2026-01-01',
  level: '組',
  boundary: '2026年度',
  confirmed: true,
  synthetic: false,
  hash: '',
}
function entry(csv: string): Entry {
  const rows = parseCSV(csv)
  const x = blank()
  x.p.inquiry.kind = 'comparison'
  x.p.inquiry.comparisonKind = 'rate'
  const e = mapTable(x, rows, { ...suggest(rows[0]), ...meta })
  e.settings.checks = [true, true, true]
  return e
}
const results: [string, boolean, boolean][] = []
const expect = (name: string, got: boolean, want: boolean) => results.push([name, got, want])
const cases = {
  composition: '組,学年,参加,対象\n甲,1,30,40\n甲,2,10,20\n乙,1,5,10\n乙,2,30,80',
  bounded: '組,参加,対象,未確認\n甲,45,100,40\n乙,60,100,0',
}
for (const [name, csv] of Object.entries(cases)) {
  for (const approved of name === 'composition' ? [false, true] : [false]) {
    const e = entry(csv)
    e.settings.approved = approved
    const z = await run(e)
    if (!z.audit) throw Error('no audit ' + z.reason)
    const { a, certificate: c } = z.audit
    const tag = name + (approved ? '/approved' : '')
    expect(tag + ' 原本', await verifyCertificate(a, c, approved), true)
    // 1) 方向だけ変える（ハッシュ未更新）
    const flipped = structuredClone(a)
    const m = flipped.model as { operator: string }
    m.operator = m.operator === 'gt' ? 'lt' : 'gt'
    expect(tag + ' 方向変更・旧ハッシュ', await verifyCertificate(flipped, c, approved), false)
    // 2) 方向を変えてハッシュを再計算（結果は旧のまま）
    const c2 = structuredClone(c)
    c2.modelHash = await hash(flipped)
    // 反転後の正しい判定が元と同じなら、同一の証明書を受理するのが正しい（初版の期待値の誤りを修正）
    const ef = structuredClone(e)
    ef.settings.operator = m.operator as 'gt' | 'lt'
    const same = (await run(ef)).audit?.certificate.result.status === c.result.status
    expect(tag + ' 方向変更・ハッシュ再計算' + (same ? '（判定が同一）' : ''), await verifyCertificate(flipped, c2, approved), same)
    // 3) 状態の書換え
    for (const st of ['ROBUST', 'REFUTED', 'SENSITIVE', 'UNKNOWN']) {
      if (st === c.result.status) continue
      const c3 = structuredClone(c)
      ;(c3.result as { status: string }).status = st
      expect(tag + ' 状態→' + st, await verifyCertificate(a, c3, approved), false)
    }
    // 4) 承認フラグの不一致
    const c4 = structuredClone(c)
    c4.approved = !approved
    // 承認は構成比でのみ意味を持つ（欠測では run が常に false を使う）
    expect(tag + ' 承認フラグ反転' + (name === 'bounded' ? '（欠測では無関係）' : ''), await verifyCertificate(a, c4, !approved), name === 'bounded')
    // 5) 余分な主張
    const c5 = structuredClone(c)
    ;(c5.result as Record<string, unknown>).note = '統計的に有意'
    expect(tag + ' 結果に余分なキー', await verifyCertificate(a, c5, approved), false)
    const c6 = structuredClone(c) as unknown as Record<string, unknown>
    c6.claim = '因果がある'
    expect(tag + ' 証明書に余分なキー', await verifyCertificate(a, c6 as never, approved), false)
    // 6) 前提の書換え（unknown にして証明書は旧のまま、ハッシュ再計算）
    const a7 = structuredClone(a)
    a7.prerequisites.independence = 'unknown'
    const c7 = structuredClone(c)
    c7.modelHash = await hash(a7)
    expect(tag + ' 前提を未確認に・ハッシュ再計算', await verifyCertificate(a7, c7, approved), false)
    // 7) run の prior 照合：方向を変えた入力に旧証拠を渡す
    const e8 = structuredClone(e)
    e8.settings.operator = e.settings.operator === 'gt' ? 'lt' : 'gt'
    const z8 = await run(e8, z.audit)
    expect(tag + ' 方向変更した入力に旧証拠', !!z8.audit, false)
    expect(tag + ' 同じ入力に旧証拠', !!(await run(e, z.audit)).audit, true)
  }
}
let bad = 0
for (const [name, got, want] of results) {
  const ok = got === want
  if (!ok) bad++
  console.log((ok ? 'OK  ' : 'NG  ') + name + ' → ' + (got ? '受理' : '拒否') + '（期待 ' + (want ? '受理' : '拒否') + '）')
}
console.log(bad ? bad + ' 件の不一致' : results.length + ' 件すべて期待どおり')
process.exitCode = bad ? 1 : 0

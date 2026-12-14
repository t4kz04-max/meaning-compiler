// Claude Code 独立検証（rc.2）。製品コードは読み取りのみ。期待値は src/math・src/verify を使わず
// BigInt の交差乗算と全列挙で独立に計算する。CSV → mapTable → run → 表示文（claim/refutation）の全経路を照合。
// 実行: npx tsx tests/independent/oracle_rc2.ts  （乱数 seed 固定。外部通信なし）
import assert from 'node:assert/strict'
import { blank, parseCSV, mapTable, suggest, participation, type Entry } from '../../src/data'
import { run } from '../../src/run'
import { claim, refutation } from '../../src/Canvas'

let seed = 20261214
// mulberry32（初版の LCG は下位ビットの周期が短く、同率ばかり生成したため置換）
const rnd = (n: number) => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = seed
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n)
}
type Op = 'gt' | 'ge' | 'lt' | 'le' | 'eq' | 'ne'
const holds = (c: number, op: Op) =>
  ({ gt: c > 0, ge: c >= 0, lt: c < 0, le: c <= 0, eq: c === 0, ne: c !== 0 })[op]
// a/b ? c/d  → sign of a*d - c*b (b,d > 0)
const cmpFrac = (a: bigint, b: bigint, c: bigint, d: bigint) => {
  const x = a * d - c * b
  return x > 0n ? 1 : x < 0n ? -1 : 0
}
const verdict = (votes: boolean[]) =>
  votes.every(Boolean) ? 'ROBUST' : votes.some(Boolean) ? 'SENSITIVE' : 'REFUTED'
const complement: Record<Op, Op> = { gt: 'le', lt: 'ge', ge: 'lt', le: 'gt', eq: 'ne', ne: 'eq' }
const mirror: Record<Op, Op> = { gt: 'lt', lt: 'gt', ge: 'le', le: 'ge', eq: 'eq', ne: 'ne' }
const meta = {
  ...participation(),
  title: '独立検証用合成例',
  license: '合成',
  date: '2026-01-01',
  level: '組',
  boundary: '2026年度',
  confirmed: true,
  synthetic: false,
  hash: '',
}
function entryFrom(csv: string, comparison: boolean, pair?: [string,string]): Entry {
  const rows = parseCSV(csv)
  const x = blank()
  if (comparison) {
    x.p.inquiry.kind = 'comparison'
    x.p.inquiry.comparisonKind = 'rate'
  }
  return mapTable(x, rows, { ...suggest(rows[0]), ...meta, pair })
}
const stats: Record<string, number> = {}
const bump = (k: string) => (stats[k] = (stats[k] || 0) + 1)
const problems: string[] = []
const fail = (msg: string) => {
  if (problems.length < 40) problems.push(msg)
  bump('PROBLEM')
}
async function statusOf(e: Entry, op: Op, approved = false) {
  const x = structuredClone(e)
  x.settings = { ...x.settings, operator: op, approved, checks: [true, true, true] }
  const z = await run(x)
  return { x, z, s: z.audit?.certificate.result.status ?? 'NONE:' + z.reason }
}
// 1. 構成比：2群×1〜4層。同率・0件・全員成功・層間同率を意図的に混ぜる。
for (let t = 0; t < 1500; t++) {
  const layers = 1 + rnd(4)
  const names = ['甲', '乙']
  const swap = rnd(2) === 1
  const cells: { k: number; n: number }[][] = [[], []]
  for (let g = 0; g < 2; g++)
    for (let l = 0; l < layers; l++) {
      const n = 1 + rnd(rnd(5) === 0 ? 3 : 200)
      cells[g].push({ n, k: rnd(4) === 0 ? [0, n][rnd(2)] : rnd(n + 1) })
    }
  if (rnd(5) === 0) cells[1][0] = { k: cells[0][0].k * 2, n: cells[0][0].n * 2 } // 層の同率
  if (rnd(8) === 0) {
    // 全体の同率（層は異なりうる）
    const ta = cells[0].reduce((s, c) => [s[0] + c.k, s[1] + c.n], [0, 0])
    cells[1] = cells[1].map((c, j) => (j === 0 ? { k: ta[0], n: ta[1] } : { k: 0, n: 0 }))
    if (layers > 1) continue // n=0 は不正入力として別試験
  }
  const order = swap ? [1, 0] : [0, 1]
  const csv =
    '組,学年,参加,対象\n' +
    order
      .flatMap((g) => cells[g].map((c, l) => names[g] + ',' + (l + 1) + ',' + c.k + ',' + c.n))
      .join('\n')
  const e = entryFrom(csv, true)
  // 表の出現順で左右が決まる
  const left = cells[order[0]],
    right = cells[order[1]]
  const tot = (cs: typeof left) => cs.reduce((s, c) => [s[0] + BigInt(c.k), s[1] + BigInt(c.n)], [0n, 0n])
  const [la, ln] = tot(left),
    [ra, rn] = tot(right)
  const overall = cmpFrac(la, ln, ra, rn)
  // 既定方向：全体率の高い側（同率は左＞右）
  const expectDefault: Op = overall < 0 ? 'lt' : 'gt'
  if (e.settings.mode !== 'composition') fail('mode ' + e.settings.mode + ' ' + csv)
  if (e.settings.operator !== expectDefault) fail('default dir ' + e.settings.operator + ' ' + csv)
  bump('composition-cases')
  for (const approved of [false, true])
    for (const op of ['gt', 'ge', 'lt', 'le'] as Op[]) {
      const strata = left.map((c, j) =>
        cmpFrac(BigInt(c.k), BigInt(c.n), BigInt(right[j].k), BigInt(right[j].n)),
      )
      const expected = approved ? verdict(strata.map((c) => holds(c, op))) : verdict([holds(overall, op)])
      const { x, z, s } = await statusOf(e, op, approved)
      bump('composition-checks')
      bump('comp-' + (approved ? 'common-' : 'overall-') + s)
      if (s !== expected) fail(`comp ${op} approved=${approved} got ${s} want ${expected}\n${csv}`)
      // 否定命題：REFUTED なら補命題は ROBUST
      if (s === 'REFUTED') {
        const neg = await statusOf(e, complement[op], approved)
        bump('negation-checks')
        if (neg.s !== 'ROBUST') fail(`negation ${op}->${complement[op]} ${neg.s}\n${csv}`)
        const text = refutation(x, z)
        if (!text.includes(claim(x, true))) fail('refutation text lacks complement ' + text)
        // 「さらに …ことも確かです」の命題は実際に ROBUST か
        if (text.includes('さらに')) {
          bump('extra-claims')
          const hit = (['gt', 'lt', 'ge', 'le'] as Op[]).find((o) =>
            text.includes('さらに、' + claim({ ...x, settings: { ...x.settings, operator: o } })),
          )
          if (!hit) fail('extra claim unparsable ' + text)
          else if ((await statusOf(e, hit, approved)).s !== 'ROBUST')
            fail('extra claim not robust ' + text + '\n' + csv)
        }
        // 正式版で追加。上で独立に求めた比較符号から同率の表示範囲を検査。
        if (text.includes('全体では同率です。') !== (!approved && overall === 0))
          fail('overall tie label ' + text)
        if (text.includes('各層で同率') !== (approved && strata.every(c => c === 0)))
          fail('common tie label ' + text)
        if (text.includes('すべて同率')) fail('ambiguous tie label ' + text)
        // 「すべて同率です」は本当に全層・全体で同率か
        if (text.includes('すべて同率')) {
          bump('all-tie-texts')
          // 承認時は層ごとの差、非承認時は全体の差が対象。文言「すべて」は層も同率であることを含意する
          const allTie = strata.every((c) => c === 0) && (approved || overall === 0)
          if (!allTie) {
            bump('all-tie-text-but-strata-differ')
            if (!stats['example-all-tie']) {
              stats['example-all-tie'] = 1
              console.log('EXAMPLE「すべて同率」but strata differ  approved=' + approved + ' op=' + op)
              console.log(csv)
              console.log(text)
            }
          }
        }
      }
      // 群の交換 + 方向の反転で同じ判定
      if (!approved || rnd(2) === 0) {
        const swapped =
          '組,学年,参加,対象\n' +
          [...order]
            .reverse()
            .flatMap((g) => cells[g].map((c, l) => names[g] + ',' + (l + 1) + ',' + c.k + ',' + c.n))
            .join('\n')
        const m = await statusOf(entryFrom(swapped, true), mirror[op], approved)
        bump('swap-checks')
        if (m.s !== s) fail(`swap ${op} ${s} vs ${m.s}\n${csv}`)
        // 表示文は同じ命題（群名と記号が入れ替わっても同一文）
        if (claim(x) !== claim(m.x)) fail('claim text differs after swap: ' + claim(x) + ' / ' + claim(m.x))
      }
    }
}
// 2. 欠測・閾値：2群比較（層ごとの未確認を合算）と単一群の閾値。全列挙で期待値。
for (let t = 0; t < 900; t++) {
  const comparison = rnd(3) > 0
  const groups = comparison ? 2 : 1
  const layers = 1 + rnd(2)
  const rows: { g: number; k: number; u: number; n: number }[] = []
  for (let g = 0; g < groups; g++)
    for (let l = 0; l < layers; l++) {
      const n = 1 + rnd(30)
      const u = rnd(Math.min(n, 7) + 1)
      const k = rnd(n - u + 1)
      rows.push({ g, k, u, n })
    }
  const head = layers > 1 ? '組,学年,参加,対象,未確認' : '組,参加,対象,未確認'
  const csv =
    head +
    '\n' +
    rows
      .map((r, j) => ['甲', '乙'][r.g] + (layers > 1 ? ',' + ((j % layers) + 1) : '') + ',' + r.k + ',' + r.n + ',' + r.u)
      .join('\n')
  let e: Entry
  try {
    e = entryFrom(csv, comparison)
  } catch (err) {
    fail('import ' + err + '\n' + csv)
    continue
  }
  if (e.settings.mode !== 'bounded_outcome') {
    fail('bounded mode ' + e.settings.mode)
    continue
  }
  const thrNum = rnd(1001),
    thr = (thrNum / 10).toString() // 0.0〜100.0
  if (!comparison) e.settings.threshold = thr
  const by = (g: number) => rows.filter((r) => r.g === g)
  // 各行を独立に 0..u で列挙（合算で到達する整数をすべて得る）
  const reach = (rs: typeof rows) => {
    let s = new Set([0])
    for (const r of rs) {
      const next = new Set<number>()
      for (const a of s) for (let x = 0; x <= r.u; x++) next.add(a + x)
      s = next
    }
    return [...s]
  }
  for (const op of ['gt', 'ge', 'lt', 'le', 'eq', 'ne'] as Op[]) {
    const A = by(0),
      kA = A.reduce((s, r) => s + r.k, 0),
      nA = A.reduce((s, r) => s + r.n, 0)
    const votes: boolean[] = []
    for (const xa of reach(A)) {
      if (comparison) {
        const B = by(1),
          kB = B.reduce((s, r) => s + r.k, 0),
          nB = B.reduce((s, r) => s + r.n, 0)
        for (const xb of reach(B))
          votes.push(holds(cmpFrac(BigInt(kA + xa), BigInt(nA), BigInt(kB + xb), BigInt(nB)), op))
      } else votes.push(holds(cmpFrac(BigInt(kA + xa) * 1000n, BigInt(nA), BigInt(thrNum), 1n), op)) // 率×1000 と 閾値×10（どちらも‰単位）
    }
    const expected = verdict(votes)
    const { x, z, s } = await statusOf(e, op)
    bump('bounded-checks')
    bump('bounded-' + s)
    if (s !== expected) fail(`bounded ${op} thr=${thr} got ${s} want ${expected}\n${csv}`)
    if (s === 'REFUTED') {
      const neg = await statusOf(e, complement[op])
      bump('negation-checks')
      if (neg.s !== 'ROBUST') fail(`bounded negation ${op} ${neg.s}\n${csv}`)
      if (!refutation(x, z).includes(claim(x, true))) fail('bounded refutation text')
    }
  }
}
// 3. 境界の個別ケース
{
  // 全体は同率（4/6 と 4/6）だが層は異なる。非承認の「全体では甲＞乙」は REFUTED。
  const e = entryFrom('組,学年,参加,対象\n甲,1,1,2\n甲,2,3,4\n乙,1,2,3\n乙,2,2,3', true)
  for (const approved of [false, true]) {
    const { x, z, s } = await statusOf(e, 'gt', approved)
    console.log('CASE overall-tie strata-differ approved=' + approved + ' gt → ' + s + ' ｜ ' + claim(x))
    console.log('   ' + refutation(x, z))
  }
  // 1層だけ・0件同士
  const zero = entryFrom('組,学年,参加,対象\n甲,1,0,5\n乙,1,0,7', true)
  for (const op of ['gt', 'ge'] as Op[]) {
    const { x, z, s } = await statusOf(zero, op, true)
    console.log('CASE zero-zero ' + op + ' → ' + s + ' ｜ ' + claim(x) + ' ｜ ' + refutation(x, z))
  }
  // 正式版への移植時に3群の入力にだけ比較対象を明示。独立した期待値の計算は原本どおり。
  const three = entryFrom('組,学年,参加,対象\n甲,1,5,10\n乙,1,6,10\n丙,1,9,10', true, ['丙', '乙'])
  const r3 = await statusOf(three, 'gt', false)
  console.log('CASE three-groups → ' + r3.s + ' ｜ ' + claim(r3.x) + ' ｜ scope ' + JSON.stringify([three.p.inquiry.scope.geo.ids, three.p.inquiry.otherScope?.geo.ids]))
  // 欠測：等号を含む上限（未確認全員が成功してちょうど同率）
  const eqb = entryFrom('組,参加,対象,未確認\n甲,40,100,20\n乙,60,100,0', true)
  for (const op of ['gt', 'ge', 'lt', 'eq', 'ne'] as Op[]) {
    const { x, z, s } = await statusOf(eqb, op)
    console.log('CASE bounded-tie-upper ' + op + ' → ' + s + ' ｜ ' + claim(x) + (s === 'REFUTED' ? ' ｜ ' + refutation(x, z) : ''))
  }
  // 前提を1つでも外すと監査なし
  const p0 = structuredClone(eqb)
  p0.settings = { ...p0.settings, checks: [true, false, true] }
  console.log('CASE prerequisite-missing → ' + ((await run(p0)).audit ? 'AUDIT' : 'NO AUDIT: ' + (await run(p0)).reason))
}
console.log(JSON.stringify({ seed: 20261214, ...stats }, null, 1))
if (problems.length) {
  console.log(problems.join('\n----\n'))
  process.exitCode = 1
} else console.log('NO MISMATCH')

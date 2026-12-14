import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { demo, blank, decodeCSV, parseCSV, mapTable, suggest, participation } from '../src/data'
import { run } from '../src/run'
import { sha256 } from '../src/sha256'
import { fmt, q } from '../src/math'
import { refutation } from '../src/Canvas'

for (const size of [0, 1, 55, 56, 63, 64, 65, 127, 128, 5000, 1048576]) {
  const buf = Buffer.alloc(size, 0xaf)
  assert.equal(Buffer.from(sha256(buf)).toString('hex'), createHash('sha256').update(buf).digest('hex'))
}
assert.match(fmt(q(-1, 1000000)), /0未満/)
assert.match(fmt(q(1, 1000001), ' pp'), /0より大きく/)
assert.equal(fmt(q(0)), '0%')
assert.throws(() => decodeCSV(Uint8Array.of(255, 255).buffer), /UTF-8/)
const text = '組,学年,参加,対象\n甲,1, 30,40\n\n甲,2,10,20\n乙,1,5,10\n乙,2,30,80\n,,,'
assert.throws(() => parseCSV(text), /空行/)
const rows = parseCSV(text, ',', true)
const m = {
  ...suggest(rows[0]),
  ...participation(),
  title: '独立確認用合成例',
  license: '合成',
  date: '2026-01-01',
  level: '組',
  boundary: '年度',
  confirmed: true,
  synthetic: false,
  hash: '',
}
const x = blank()
x.p.inquiry.kind = 'comparison'
x.p.inquiry.comparisonKind = 'rate'
assert.throws(() => mapTable(x, rows, m), /30/)
m.trimNumbers = true
const sample = mapTable(x, rows, m)
assert.equal(sample.settings.operator, 'gt')
const second = mapTable(sample, rows, m)
assert.equal(second.p.plan.primary.dataset, 'D2')
assert.equal(mapTable(sample, rows, { ...m, keepPlan: true }).p.plan.primary.dataset, 'D1')
for (const [field, rule] of [
  ['measure', 'R02'],
  ['definitionRevision', 'R02'],
  ['population', 'R03'],
  ['unit', 'R06'],
]) {
  const mismatch = mapTable(x, rows, { ...m, numerator: { ...m.numerator, [field]: '別' } })
  mismatch.settings.checks = [true, true, true]
  const result = await run(mismatch)
  assert.equal(result.audit, null)
  assert(result.selected.issues.some((d) => d.ruleId === rule))
}
for (let j = 0; j < 3; j++) {
  const x = demo(j)
  assert.equal((await run(x)).audit, null)
  for (let k = 0; k < 3; k++) {
    x.settings.checks = [true, true, true]
    x.settings.checks[k] = false
    assert.equal((await run(x)).audit, null)
  }
}
const tie = demo(0)
tie.settings.checks = [true, true, true]
tie.settings.approved = true
tie.p.datasets[0].rows[0].values.k = '8'
const z = await run(tie)
assert.equal(z.audit?.certificate.result.status, 'REFUTED')
assert.match(refutation(tie, z), /同率/)
assert.doesNotMatch(refutation(tie, z), /より高い/)
tie.settings.operator = 'le'
assert.equal((await run(tie)).audit?.certificate.result.status, 'SENSITIVE')
// Bounds that include equality must never be displayed as strict reversal.
const boundary = demo(1)
boundary.settings.checks = [true, true, true]
boundary.p.datasets[0].rows[0].values.u = '15'
const equality = await run(boundary)
assert.equal(equality.audit?.certificate.result.status, 'REFUTED')
assert.match(refutation(boundary, equality), /≤ B の割合（同率を含む）/)
boundary.settings.operator = 'ge'
assert.equal((await run(boundary)).audit?.certificate.result.status, 'SENSITIVE')
let seed = 776655
const rand = (n) => (seed = (seed * 48271) % 2147483647) % n
for (let t = 0; t < 240; t++) {
  const bounded = t % 2 === 1,
    totals = [
      [0, 0, 0],
      [0, 0, 0],
    ]
  const lines = []
  for (let j = 0; j < 2; j++)
    for (let layer = 0; layer < 3; layer++) {
      const n = rand(120) + 1,
        u = bounded ? rand(n) : 0,
        k = rand(n - u + 1)
      const a = totals[j]
      a[0] += k
      a[1] += n
      a[2] += u
      lines.push([(j ? '乙' : '甲') + t, '層' + layer, k, n, ...(bounded ? [u] : [])].join(','))
    }
  const cells = parseCSV(
    ['組,学年,参加,対象' + (bounded ? ',未確認' : ''), lines[0], ...lines.slice(1).reverse()].join('\n'),
  )
  const entry = mapTable(x, cells, { ...m, ...suggest(cells[0]) })
  entry.settings.checks = [true, true, true]
  const r = (await run(entry)).audit?.certificate.result
  const [[a, n, u], [b, d, v]] = totals
  function compare(value, num, den) {
    const [p, q] = value.split('/').map(Number)
    assert.equal(p * den, num * q)
  }
  if (bounded) {
    assert.equal(r.kind, 'bounded_outcome')
    compare(r.min.value, a * d - (b + v) * n, n * d)
    compare(r.max.value, (a + u) * d - b * n, n * d)
  } else {
    assert.equal(r.kind, 'composition')
    compare(r.overall[0], a, n)
    compare(r.overall[1], b, d)
    assert.equal(entry.settings.operator, a * d < b * n ? 'lt' : 'gt')
    assert.equal(r.status, a * d === b * n ? 'REFUTED' : 'ROBUST')
  }
}
console.log('RC2 SHA-256, display, CSV, prerequisites, tie and 240 CSV-to-run cases (seed 776655) OK')

assert.equal(readFileSync('evaluation/records.csv', 'utf8').trim().split('\n').length, 1)
for (let i = 0; i < 3; i++) {
  for (const task of ['composition', 'missing', 'methods']) {
    const input = parseCSV(readFileSync('evaluation/' + task + '-' + (i + 1) + '.csv', 'utf8'))
    const subject = mapTable(task === 'methods' ? blank() : x, input, { ...m, ...suggest(input[0]) })
    subject.settings.checks = [true, true, true]
    subject.settings.approved = task === 'composition'
    const r = (await run(subject)).audit?.certificate.result
    if (task === 'composition') {
      assert(r.reversal)
      const delta = i === 1 ? '-1/10' : '1/10'
      assert.deepEqual(r.range, [delta, delta])
      assert.deepEqual(
        r.overall,
        [
          [q(29, 110), q(81, 110)],
          [q(81, 110), q(29, 110)],
          [q(38, 110), q(72, 110)],
        ][i],
      )
    } else if (task === 'missing') {
      assert.equal(r.status, 'SENSITIVE')
      assert.deepEqual([r.min.value, r.max.value], [q([-15, -20, -10][i], 100), q([25, 10, 15][i], 100)])
    } else {
      assert.equal(r.status, 'REFUTED')
      assert.deepEqual(r.observed, Array(2).fill(q([5, 4, 6][i], 10)))
    }
  }
}
console.log('Nine synthetic tasks match scoring key; empty record template. No participant data.')

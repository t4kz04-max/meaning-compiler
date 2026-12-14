import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { blank, mapTable, parseCSV, undeclared, type Mapping } from '../src/data'
import { run } from '../src/run'
import { refutation } from '../src/Canvas'

// Expectations and declarations are independent of the app's participation preset.
const m: Mapping = {
  area: 0,
  layer: 1,
  k: 2,
  n: 3,
  u: -1,
  title: '回帰用合成表',
  license: '試験用',
  level: '組',
  boundary: '年度',
  date: '2026-04-01',
  hash: '',
  confirmed: true,
  synthetic: false,
  numerator: { measure: '参加者数', population: '参加者', definitionRevision: 'v1', unit: '人' },
  denominator: { measure: '対象者数', population: '対象者', definitionRevision: 'v1', unit: '人' },
}
const x = blank()
x.p.inquiry.kind = 'comparison'
x.p.inquiry.comparisonKind = 'rate'
const rows = parseCSV('組,学年,参加,対象\n甲,1,1,2\n甲,2,3,4\n乙,1,2,3\n乙,2,2,3')
const prepare = (cells = rows, mapping = m) => {
  const e = mapTable(x, cells, mapping)
  e.settings.checks = [true, true, true]
  return e
}
const tie = prepare()
const whole = await run(tie)
assert.equal(whole.audit?.certificate.engine, '2.0.0')
assert.equal(whole.audit?.certificate.result.status, 'REFUTED')
assert.deepEqual(whole.audit?.certificate.result.overall, ['2/3', '2/3'])
assert.match(refutation(tie, whole), /全体では同率です。$/)
assert.doesNotMatch(refutation(tie, whole), /すべて|各層|共通/)
tie.settings.approved = true
const mixed = await run(tie)
assert.equal(mixed.audit?.certificate.result.status, 'SENSITIVE')
assert.deepEqual(mixed.audit?.certificate.result.range, ['-1/6', '1/12'])
assert.equal(refutation(tie, mixed), '')
// Equal within both strata, unequal overall (1/4 versus 3/4).
const stratified = prepare(parseCSV('組,学年,参加,対象\n甲,1,0,3\n甲,2,1,1\n乙,1,0,1\n乙,2,3,3'))
stratified.settings.approved = true
const common = await run(stratified)
assert.deepEqual(common.audit?.certificate.result.overall, ['1/4', '3/4'])
assert.match(refutation(stratified, common), /各層で同率.*共通の構成比でも同率/)
assert.doesNotMatch(refutation(stratified, common), /全体では/)
console.log('M01 overall-only tie and stratum-only ties OK')

const four = [...rows, ['丙', '1', '1', '1'], ['丙', '2', '2', '2'], ['丁', '1', '0', '99']]
assert.throws(() => prepare(four), /2群/)
for (const pair of [
  ['甲', '甲'],
  ['甲', '外'],
  ['', '乙'],
] as [string, string][])
  assert.throws(() => prepare(four, { ...m, pair }), /2群/)
const chosen = prepare(four, { ...m, pair: ['乙', '丙'] })
assert.equal(chosen.p.datasets[0].rows.length, 7)
assert.equal(chosen.settings.operator, 'lt')
const outcome = await run(chosen)
assert.deepEqual(outcome.audit?.certificate.result.overall, ['2/3', '1/1'])
assert.equal(outcome.audit?.a.prerequisites.evidence.length, 4)
console.log('S01 explicit pair, invalid selections, preserved rows, direction and evidence OK')

const empty = { ...m, ...undeclared() }
assert.throws(() => prepare(rows, empty), /指標/)
const pending = prepare(rows, { ...empty, confirmed: false })
for (const c of pending.p.datasets[0].columns.filter((c) => c.role === 'measure'))
  assert.deepEqual([c.measure, c.population, c.unit, c.definitionRevision], [null, null, null, null])
const unknown = await run(pending)
assert.equal(unknown.selected.state, 'U')
assert.equal(unknown.feasibility, 'U')
assert.equal(unknown.audit, null)
for (const key of ['numerator', 'denominator'] as const) {
  for (const [field, rule] of Object.entries({
    measure: 'R02',
    definitionRevision: 'R02',
    population: 'R03',
    unit: 'R06',
  })) {
    const mismatch = prepare(rows, { ...m, [key]: { ...m[key], [field]: '別の定義' } })
    const result = await run(mismatch)
    assert.equal(result.audit, null)
    assert.equal(result.selected.state, 'F')
    assert(result.selected.issues.some((d) => d.ruleId === rule))
  }
}
console.log('P2-05 null declaration, U/U, 8 independent mismatches OK')
for (const path of ['RUN.md', 'START-HERE.txt']) {
  const guide = readFileSync(path, 'utf8')
  for (const term of ['1万行', '10万行', 'rc.2', '中断', '秒']) assert(guide.includes(term), term)
}
console.log('S02 performance guidance present in both guides')

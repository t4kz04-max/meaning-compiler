import assert from 'node:assert/strict'
import fs from 'node:fs'
import { compile, core, or, method } from '../src/engine'
import { validateProject } from '../src/schema'
import { hash, q, add, dec, sub } from '../src/math'
import { auditClaim } from '../src/audit'
import { verifyCertificate } from '../src/verify'
const read = (dir: string, name: string) =>
  JSON.parse(fs.readFileSync('design/' + dir + '/' + name, 'utf8'))
const projects = read('fixtures', 'expected.json').cases
const audits = read('fixtures_v2', 'expected.json').cases
const P = (i = 2) => validateProject(read('fixtures', projects[i - 1].file))
const A = (i = 1) => read('fixtures_v2', audits[i - 1].file)
const eq = assert.deepStrictEqual
async function proof(a, approved = false) {
  const result = auditClaim(a, approved)
  const cert = {
    result,
    engine: '2.0.0',
    approved,
    modelHash: await hash(a),
    ruleId: '08/' + a.model.kind,
  }
  if (result.kind !== 'invalid') assert(await verifyCertificate(a, cert, approved))
  return cert
}
for (const [i, t] of projects.entries()) {
  const z = compile(P(i + 1)),
    v = z.selected
  eq([z.feasibility, v.state, v.draft, v.expected], [t.feasibility, t.conformity, t.draft, t.reference])
  for (const code of t.diagnosticIncludes) assert(v.issues.some((x) => x.code === code))
  if (i === 6) eq(z.options[0].inquiry.scope.time.start, '2020-10-01')
  console.log('PASS', t.file)
}
for (const [i, t] of audits.entries()) {
  const r = (await proof(A(i + 1), true)).result
  if (t.status) eq(r.status, t.status)
  if (t.differenceMin) eq([r.min.value, r.max.value], [t.differenceMin, t.differenceMax])
  if (t.leftMin) eq(r.left, [t.leftMin, t.leftMax])
  if (t.leftOverall)
    eq(
      [r.reversal, ...r.overall, ...r.common, ...r.range],
      [
        t.reversal,
        t.leftOverall,
        t.rightOverall,
        t.leftCommon,
        t.rightCommon,
        t.commonDiffMin,
        t.commonDiffMax,
      ],
    )
  if (t.equivalence) {
    eq(r.observed, [t.observedLeft, t.observedRight])
    eq(r.status, t.equivalence === 'EQUIVALENT' ? 'ROBUST' : 'REFUTED')
    if (t.exampleLeft) eq([r.example, ...r.values], [t.exampleAssignment, t.exampleLeft, t.exampleRight])
  }
  console.log('PASS', t.file)
}

import { demo as uncheckedDemo, participation, parseCSV, blank, mapTable } from '../src/data'
import { run } from '../src/run'
import { restore } from '../src/store'
import os from 'node:os'
console.log(new Date().toISOString(), process.version, os.platform(), os.release(), os.cpus()[0].model)
function demo(j:number){
 const x=uncheckedDemo(j)
 x.settings.checks=[true,true,true]
 return x
}
function mutate(fn, idx = 2) {
  const p = P(idx)
  fn(p.datasets[0], p)
  return compile(p)
}
const state = (fn, idx = 2) => mutate(fn, idx).selected.state
eq(new Set(P(5).datasets[0].rows.map((r) => r.values.population)).size, 1)
const bad = P(5)
bad.plan.primary.method = 'distinct'
assert.throws(() => validateProject(bad))
eq(
  mutate((d, p) => {
    const u = structuredClone(d)
    u.id = 'u'
    u.columns[1].status = 'unknown'
    p.datasets.unshift(u)
  }).candidates.map((x) => x.state),
  ['U', 'F', 'T', 'F'],
)
eq(compile(P(7), 1).feasibility, 'U')
for (const [value, want] of [
  ['wrong', 'F'],
  [null, 'U'],
]) {
  eq(
    state((d) => (d.scope.geo.boundaryVersion = value)),
    want,
  )
  eq(
    state((d) => (d.columns[1].definitionRevision = value)),
    want,
  )
}
eq(
  state((d) => (d.rows[0].values.eligible = '0')),
  'F',
)
eq(
  state((d) => (d.rows[1].values.area = 'A'), 5),
  'F',
)
eq(
  state((d) => (d.partition.disjoint = 'no')),
  'F',
)
const comparison = mutate((d, p) => {
  d.rows[0].values.participants = '3'
  d.rows[0].values.eligible = '5'
  d.rows[1].values.participants = '1'
  d.rows[1].values.eligible = '2'
  const i = p.inquiry,
    b = p.plan.primary
  i.kind = 'comparison'
  i.comparisonKind = 'rate'
  i.otherScope = structuredClone(i.scope)
  i.otherScope.geo.ids = ['B']
  b.scope.geo.ids = i.scope.geo.ids = ['A']
  p.plan.secondary = { ...b, scope: i.otherScope }
})
eq([comparison.selected.state, comparison.selected.draft], ['T', '1/10'])
eq(
  state((d, p) => (p.inquiry.queryType = 'causal')),
  'U',
)
eq(mutate((d, p) => p.inquiry.lockedAxes.push('time'), 7).options, [])
eq(compile(P(4)).core, [])
eq(
  state((d) => (d.source.status = 'unknown')),
  'U',
)
eq(add(dec('0.1'), dec('0.2')), '3/10')
eq(mutate((d) => d.rows.reverse()).selected.expected, '91/110')
eq(
  mutate((d, p) => {
    d.columns[1].unit = 'g'
    p.inquiry.numerator.unit = 'kg'
  }, 6).selected.expected,
  '1/5',
)
function split(d) {
  d.scope.geo.ids.push('C')
  const row = d.rows[0]
  row.values.eligible = '50'
  row.values.participants = '45'
  d.rows.push({ id: 'c', values: { ...row.values, area: 'C' } })
}
for (const j of [2, 3]) {
  const z = mutate((d, p) => {
    split(d)
    p.inquiry.scope.geo.ids.push('C')
    p.plan.primary.scope.geo.ids.push('C')
  }, j)
  eq(z.selected.expected, j === 2 ? '91/110' : '19/30')
}
eq(parseCSV('\uFEFFid,k,n\r\n"x,""y",,5\n'), [
  ['id', 'k', 'n'],
  ['x,"y', '', '5'],
])
for (const s of [
  'a,a\nx,y',
  'a,b\nx',
  'a\n"x',
  'a\n' + 'z'.repeat(65537),
  'z'.repeat(25 * 1024 * 1024 + 1),
])
  assert.throws(() => parseCSV(s))
assert.throws(() => dec('=1+1'))
console.log('A engine boundaries OK')
const B = (i, fn) => {
  const a = A(i)
  fn(a.model)
  return auditClaim(a)
}
eq(B(3, (m) => (m.operator = 'ge')).status, 'SENSITIVE')
eq(B(6, (m) => (m.left.n = m.left.u = 9999)).status, 'UNKNOWN')
eq(B(7, (m) => (m.strata[0].left.k = 8)).reversal, false)
eq(B(7, (m) => (m.strata[0].left.k = 1)).reversal, false)
eq(B(7, (m) => (m.strata[1].right = null)).status, 'UNKNOWN')
eq(B(7, (m) => (m.strata = [])).status, 'UNKNOWN')
eq(B(7, (m) => (m.strata[0].left.n = 0)).status, 'UNKNOWN')
eq(B(9, (m) => (m.groups[0].k = -1)).status, 'UNKNOWN')
eq(B(9, (m) => (m.groups[0].id = 'b')).status, 'UNKNOWN')
eq(
  B(1, (m) => {
    m.left = { n: 1000001, k: 500001, u: 0, f: 500000, variableId: 'x' }
    m.right = { n: 1, d: 2 }
  }).status,
  'ROBUST',
)
const swapped = A(7)
for (const row of swapped.model.strata) {
  ;[row.left, row.right] = [row.right, row.left]
  row.id += '別名'
}
swapped.model.strata.reverse()
const rev = (await proof(swapped, true)).result
eq([rev.reversal, rev.range], [true, ['-1/10', '-1/10']])
const cer = await proof(A())
for (const fn of [
  (r) => (r.form.terms[0].a = '1/2'),
  (r) => (r.max.value = '1/2'),
  (r) => (r.min.assignment.x = 1),
  (r) => (r.form.terms[0].h = 55),
  (r) => (r.status = 'ROBUST'),
]) {
  const c = structuredClone(cer)
  fn(c.result)
  eq(await verifyCertificate(A(), c), false)
}
eq(await verifyCertificate(A(2), cer), false)
for (let j = 0; j < 6; j++) {
  const x = demo(j),
    z = await run(x)
  if (j < 3) {
    assert(z.audit, z.reason)
    const saved = restore(
      JSON.parse(
        JSON.stringify({
          version: 'MC2',
          current: { entry: x, date: '', reason: '' },
          history: [],
          audit: z.audit,
        }),
      ),
    )
    eq((await run(saved.current.entry, saved.audit)).audit, z.audit)
    if (j === 1) {
      eq(z.selected.state, 'U')
      eq(z.selected.draft, null)
      eq(z.audit.conditional, true)
    }
    const before = await hash(x.p.datasets)
    if (j !== 2) {
      x.settings.trial = 5
      const y = await run(x)
      assert(y.audit)
      eq(y.audit.a.model, z.audit.a.model)
      assert.notEqual(y.inputHash, z.inputHash)
    }
    x.settings.approved = true
    await run(x)
    eq(await hash(x.p.datasets), before)
    x.p.plan.primary.method = 'mean_of_group_rates'
    eq((await run(x)).audit, null)
    x.p.inquiry.queryType = 'causal'
    eq((await run(x)).audit, null)
  }
  console.log('demo', j, z.feasibility, z.selected.state, z.audit?.certificate.result.status || '—')
}
let seed = 20261214
function rand(n) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return Math.floor((seed / 4294967296) * n)
}
for (let j = 0; j < 1200; j++) {
  const a = A(),
    m = a.model
  const cell = (variableId) => {
    const k = rand(6),
      u = rand(5),
      f = 1 + rand(4)
    return { k, u, f, n: k + u + f, variableId }
  }
  const l = (m.left = cell('x')),
    r = (m.right = j % 7 ? cell('y') : { ...l })
  const op = rand(6)
  m.operator = ['gt', 'ge', 'lt', 'le', 'eq', 'ne'][op]
  const values = []
  for (let x = 0; x <= l.u; x++)
    for (let y = 0; y <= r.u; y++)
      if (l.variableId !== r.variableId || x === y) values.push((l.k + x) * r.n - (r.k + y) * l.n)
  const truths = values.map((d) => [d > 0, d >= 0, d < 0, d <= 0, d === 0, d !== 0][op])
  const v = (await proof(a)).result
  eq(v.status, truths.every(Boolean) ? 'ROBUST' : truths.some(Boolean) ? 'SENSITIVE' : 'REFUTED')
  eq([v.min.value, v.max.value], [q(Math.min(...values), l.n * r.n), q(Math.max(...values), l.n * r.n)])
  const matrix = Array.from({ length: 5 }, () =>
    Array.from({ length: 6 }, (_, j) => String(j)).filter(() => rand(2)),
  )
  const ids = core(matrix)
  const covers = (xs) => matrix.every((row) => row.some((id) => xs.includes(id)))
  if (matrix.every((x) => x.length)) {
    assert(covers(ids))
    for (const id of ids) assert(!covers(ids.filter((x) => x !== id)))
  }
}
for (let a = 1; a <= 8; a++)
  for (let b = 1; b <= 8; b++) {
    const x = A(9)
    x.model.groups = [
      { id: 'a', n: a, k: 0 },
      { id: 'b', n: b, k: 0 },
    ]
    const r = (await proof(x)).result
    const differs = (i, j) => (i * b + j * a) * (a + b) !== 2 * a * b * (i + j)
    let any = false
    for (let i = 0; i <= a; i++) for (let j = 0; j <= b; j++) if (differs(i, j)) any = true
    eq(!!r.example, any)
    if (any) assert(differs(r.example.a, r.example.b))
  }
console.log(
  'seed 20261214: 1200 bounded exhaustive oracles, core checks and 64 exhaustive denominator pairs OK',
)
const times = []
for (let j = 0; j < 100; j++) {
  const x = demo(j % 3),
    t = performance.now()
  await run(x)
  times.push(performance.now() - t)
}
console.log('demo run p95 ms', times.sort((a, b) => a - b)[94])
const large = P(),
  d = large.datasets[0]
d.rows = Array.from({ length: 10000 }, (_, j) => ({
  id: String(j),
  values: { area: String(j), participants: '1', eligible: '2' },
}))
d.scope.geo.ids =
  large.inquiry.scope.geo.ids =
  large.plan.primary.scope.geo.ids =
    d.rows.map((r) => r.id)
const start = performance.now()
eq(compile(large).selected.expected, '1/2')
console.log('10000 row compile ms', performance.now() - start)

const joined = P(5)
joined.datasets[1].rows.push({ id: 's4', values: { school: 'S4', area: 'A' } })
eq(compile(joined).selected.expected, '200/1')
joined.plan.primary.joinMode = 'semijoin'
eq(compile(joined).selected.draft, '200/1')
eq(compile(joined).selected.state, 'T')
const unknownOnly = mutate((d, p) => {
  p.inquiry.kind = 'total'
  d.columns = d.columns.slice(0, 2)
  d.columns[1].status = 'unknown'
})
eq(
  unknownOnly.candidates.map((c) => c.state),
  ['U'],
)
eq(unknownOnly.core, [])
for (let i = 0; i < 50; i++) {
  const data = P(6),
    t = data.datasets[0]
  const n = rand(1000) + 1
  t.rows[0].values.population = String(n)
  t.rows[1].values.population = String(i)
  const first = compile(data).selected.expected
  t.rows.reverse()
  eq(compile(data).selected.expected, first)
  t.columns[1].unit = 'g'
  data.inquiry.numerator.unit = 'kg'
  for (const r of t.rows) r.values.population = String(Number(r.values.population) * 1000)
  eq(compile(data).selected.expected, first)
  const locked = P(7)
  locked.inquiry.lockedAxes.push('time')
  locked.inquiry.scope.time.start = locked.inquiry.scope.time.end = String(2050 + i)
  eq(compile(locked).options, [])
}
const invalidClaim = A()
invalidClaim.model.operator = 'significance'
eq(auditClaim(invalidClaim).status, 'UNKNOWN')
for (const key of ['fixedDenominators', 'independence', 'scopeComparable']) {
  const a = A()
  a.prerequisites[key] = 'unknown'
  eq(auditClaim(a).status, 'UNKNOWN')
}
const demoB = demo(0)
demoB.p.datasets[0].rows.pop()
assert.equal((await run(demoB)).audit, null)
const c = demo(0),
  original = await run(c)
c.p.datasets[0].rows[0].values.k = '4'
assert.match((await run(c, original.audit)).reason, /E_CERTIFICATE/)
const changed = await run(c)
assert(changed.audit)
assert.notEqual(changed.inputHash, original.inputHash)
const eqc = await proof(A(9))
eqc.result.status = 'ROBUST'
eq(await verifyCertificate(A(9), eqc), false)
console.log('metadata, locks, semijoin, source tampering, unsupported claims OK')

const csv = mapTable(blank(), parseCSV('district,k,n,u\nA,25,50,5\nB,26,50,2'), {
  area: 0,
  k: 1,
  n: 2,
  u: 3,
  layer: -1,
  date: '2026-01-01',
  level: 'district',
  boundary: 'B2026',
  ...participation(),title: 'CSV unit test',
  license: 'test only',
  confirmed: true,
  synthetic: false,
  hash: '',
})
csv.settings.checks=[true,true,true]
csv.settings.threshold = '50'
const threshold = await run(csv)
eq(threshold.selected.state, 'U')
eq(threshold.audit?.certificate.result.status, 'ROBUST')
eq(threshold.audit?.certificate.result.left, ['51/100', '29/50'])
csv.p.datasets[0].source.license = null
eq((await run(csv)).audit, null)
const weight = demo(2)
weight.p.inquiry.numerator.unit = weight.p.inquiry.denominator.unit = 'g'
for (const c of weight.p.datasets[0].columns) if (c.role === 'measure') c.unit = 'g'
eq((await run(weight)).audit, null)
console.log('aggregate threshold, unknown license, unsupported continuous outcome OK')

const permuted = demo(0)
permuted.p.datasets[0].rows.reverse()
for (const row of permuted.p.datasets[0].rows) row.values.layer += '別名'
const reordered = await run(permuted)
assert(reordered.audit)
eq(reordered.audit.certificate.result.reversal, true)
eq(reordered.audit.certificate.result.overall, ['29/110', '81/110'])
eq(
  new Set(reordered.audit.a.prerequisites.evidence.map((ref) => JSON.parse(ref)[1])),
  new Set(permuted.p.datasets[0].rows.map((row) => row.id)),
)
const otherYear = demo(0)
otherYear.p.inquiry.otherScope.time.definition = null
eq((await run(otherYear)).selected.state, 'U')
eq((await run(otherYear)).audit, null)
const invalid = A()
invalid.model.left.n = null
eq(auditClaim(invalid).status, 'UNKNOWN')
const fresh = demo(1)
fresh.settings.checks = []
eq((await run(fresh)).audit, null)
const wrongId = A()
wrongId.id = 'other'
eq(await verifyCertificate(wrongId, cer), false)
console.log('scope, row trace, missing denominator, audit prerequisites and ID checks OK')

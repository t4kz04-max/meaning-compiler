// Independent audit oracle (Claude review). Does NOT reuse production math/affine code:
// all expectations are computed with integer cross-multiplication or a separate
// BigInt rational type defined below. Only the production *entry points* are imported.
import assert from 'node:assert/strict'
import { auditClaim } from '../src/audit'
import { verifyCertificate } from '../src/verify'
import { hash } from '../src/math'

// ---------- separate rational arithmetic ----------
type R = { n: bigint; d: bigint }
const g = (a: bigint, b: bigint): bigint => (b === 0n ? (a < 0n ? -a : a) : g(b, a % b))
const R = (n: bigint | number, d: bigint | number = 1n): R => {
  let N = BigInt(n), D = BigInt(d)
  if (D < 0n) { N = -N; D = -D }
  const k = g(N, D) || 1n
  return { n: N / k, d: D / k }
}
const rs = (x: R) => `${x.n}/${x.d}`
const radd = (a: R, b: R) => R(a.n * b.d + b.n * a.d, a.d * b.d)
const rsub = (a: R, b: R) => R(a.n * b.d - b.n * a.d, a.d * b.d)
const rmul = (a: R, b: R) => R(a.n * b.n, a.d * b.d)
const rsgn = (a: R) => (a.n > 0n ? 1 : a.n < 0n ? -1 : 0)
const rcmp = (a: R, b: R) => rsgn(rsub(a, b))

let seed = 777001
const rnd = (n: number) => {
  seed = (seed * 48271) % 2147483647
  return seed % n
}
const stats: Record<string, number> = {seed}
const bump = (k: string) => (stats[k] = (stats[k] || 0) + 1)
const problems: string[] = []
function report(kind: string, detail: unknown) {
  if (problems.length < 40) problems.push(kind + ' ' + JSON.stringify(detail))
  bump('PROBLEM:' + kind)
}

async function certify(a: any, approved = false) {
  const result = auditClaim(a, approved)
  const cert = { result, engine: '2.0.0', approved, modelHash: await hash(a), ruleId: '08/' + a.model.kind }
  const ok = result.kind === 'invalid' ? null : await verifyCertificate(a, cert as any, approved)
  return { result: result as any, cert, ok }
}
const base = (model: unknown) => ({
  version: '2.0.0',
  id: 'oracle',
  sourceKind: 'synthetic',
  projectId: null,
  revision: null,
  planHash: null,
  prerequisites: {
    typeCompatible: 'confirmed',
    scopeComparable: 'confirmed',
    partitionAndCoverage: 'confirmed',
    fixedDenominators: 'confirmed',
    independence: 'confirmed',
    evidence: ['oracle'],
  },
  model,
})

// ---------- 1. bounded_outcome: brute force over all integer completions ----------
const OPS = ['gt', 'ge', 'lt', 'le', 'eq', 'ne'] as const
const holds = (op: string, s: number) =>
  ({ gt: s > 0, ge: s >= 0, lt: s < 0, le: s <= 0, eq: s === 0, ne: s !== 0 })[op]!
async function bounded(iterations: number) {
  for (let it = 0; it < iterations; it++) {
    const big = it % 5 === 0
    const cell = (id: string) => {
      const k = rnd(big ? 60 : 9), u = rnd(big ? 90 : 7), f = rnd(big ? 40 : 5) + (k + u === 0 ? 1 : 0)
      return { k, f, u, n: k + f + u, variableId: id }
    }
    const left = cell('L')
    const mode = rnd(4) // 0,1: two cells, 2: threshold, 3: same variable
    const right: any = mode === 2 ? { n: rnd(101), d: 100 } : mode === 3 ? { ...left } : cell('R')
    if (mode === 2 && rnd(3) === 0) Object.assign(right, { n: rnd(7), d: 1 + rnd(6) })
    const op = OPS[rnd(6)]
    const a = base({ kind: 'bounded_outcome', left, right, operator: op })
    const { result: r, ok } = await certify(a)
    bump('bounded')
    if (r.kind === 'invalid') {
      if (!(mode === 2 && right.n > right.d * 1e9)) report('bounded-invalid', { left, right, op, e: r.error })
      continue
    }
    if (ok !== true) report('bounded-verifier-rejects-own', { left, right, op })
    // enumerate exactly
    const xs = Array.from({ length: left.u + 1 }, (_, i) => i)
    const ys = mode === 2 ? [null] : mode === 3 ? [null] : Array.from({ length: right.u + 1 }, (_, i) => i)
    let lo: R | null = null, hi: R | null = null, someT = false, someF = false
    for (const x of xs)
      for (const y of ys) {
        const L = R(left.k + x, left.n)
        const Rv = mode === 2 ? R(right.n, right.d) : mode === 3 ? R(left.k + x, left.n) : R(right.k + y!, right.n)
        const D = rsub(L, Rv)
        if (!lo || rcmp(D, lo) < 0) lo = D
        if (!hi || rcmp(D, hi) > 0) hi = D
        holds(op, rsgn(D)) ? (someT = true) : (someF = true)
      }
    const truth = someT && someF ? 'SENSITIVE' : someT ? 'ROBUST' : 'REFUTED'
    if (rs(lo!) !== r.min.value || rs(hi!) !== r.max.value)
      report('bounded-range', { left, right, op, want: [rs(lo!), rs(hi!)], got: [r.min.value, r.max.value] })
    const size = xs.length * ys.length
    if (r.status === 'UNKNOWN') {
      bump('bounded-unknown')
      if (!(['eq', 'ne'].includes(op) && size > 4096)) report('bounded-unknown-without-cutoff', { left, right, op })
    } else if (r.status !== truth) report('bounded-status', { left, right, op, want: truth, got: r.status })
    else bump('bounded-agree')
    // the reported endpoint assignments must reproduce the reported values
    for (const e of [r.min, r.max]) {
      const x = e.assignment[left.variableId] ?? 0
      const L = R(left.k + x, left.n)
      const Rv =
        mode === 2 ? R(right.n, right.d) : mode === 3 ? L : R(right.k + (e.assignment[right.variableId] ?? 0), right.n)
      if (rs(rsub(L, Rv)) !== e.value) report('bounded-witness', { left, right, op, e })
    }
  }
}

// ---------- 2. composition: direct recomputation + weight sampling ----------
async function composition(iterations: number) {
  for (let it = 0; it < iterations; it++) {
    const m = 1 + rnd(4)
    const strata = Array.from({ length: m }, (_, i) => {
      const nA = 1 + rnd(30), nB = 1 + rnd(30)
      return { id: 'S' + String.fromCharCode(90 - i) + rnd(9), left: { k: rnd(nA + 1), n: nA }, right: { k: rnd(nB + 1), n: nB } }
    })
    if (new Set(strata.map((s) => s.id)).size !== m) continue
    for (const approved of [false, true]) {
      const a = base({ kind: 'composition', strata })
      const { result: r, ok } = await certify(a, approved)
      bump('composition')
      if (r.kind === 'invalid') { report('composition-invalid', { strata, e: r.error }); continue }
      if (ok !== true) report('composition-verifier-rejects-own', { strata })
      let kA = 0, nA = 0, kB = 0, nB = 0
      for (const s of strata) { kA += s.left.k; nA += s.left.n; kB += s.right.k; nB += s.right.n }
      // overall: cross-multiplication
      const overallSign = Math.sign(kA * nB - kB * nA) // A - B
      if (r.overall[0] !== rs(R(kA, nA)) || r.overall[1] !== rs(R(kB, nB))) report('composition-overall', { strata })
      const diffs = strata.map((s) => Math.sign(s.left.k * s.right.n - s.right.k * s.left.n))
      const strictReversal =
        (diffs.every((d) => d > 0) && overallSign < 0) || (diffs.every((d) => d < 0) && overallSign > 0)
      if (r.reversal !== strictReversal) report('composition-reversal', { strata, want: strictReversal, got: r.reversal })
      // RC2: all four directions, then exchange groups and mirror the operator.
      const signs=approved?diffs:[overallSign]
      for(const [op,mirror] of [['gt','lt'],['lt','gt'],['ge','le'],['le','ge']]){
        const votes=signs.map(d=>holds(op,d))
        const expected=votes.every(Boolean)?'ROBUST':votes.some(Boolean)?'SENSITIVE':'REFUTED'
        for(const swap of [false,true]){
          const input=base({kind:'composition',operator:swap?mirror:op,
            strata:swap?strata.map(s=>({id:s.id,left:s.right,right:s.left})):strata})
          const check=await certify(input,approved)
          assert.equal(check.ok,true)
          assert.equal(check.result.status,expected)
          bump('direction-agree')
        }
      }
      // claim: B > A (overall, or under every common weighting)
      let want: string
      if (!approved) want = overallSign < 0 ? 'ROBUST' : 'REFUTED'
      else {
        // sample vertices + random interior weights; linear in w so vertices decide, but
        // sample anyway to keep this independent of the convexity argument
        let anyBgtA = false, anyNot = false
        const ws: number[][] = strata.map((_, i) => strata.map((__, j) => (i === j ? 1 : 0)))
        for (let t = 0; t < 30; t++) ws.push(strata.map(() => 1 + rnd(50)))
        for (const w of ws) {
          // sum_i w_i (a_i - b_i), a_i=kA_i/nA_i ; use rationals
          let D = R(0)
          for (const [i, s] of strata.entries())
            D = radd(D, rmul(R(w[i]), rsub(R(s.left.k, s.left.n), R(s.right.k, s.right.n))))
          rsgn(D) < 0 ? (anyBgtA = true) : (anyNot = true)
        }
        want = anyBgtA && anyNot ? 'SENSITIVE' : anyBgtA ? 'ROBUST' : 'REFUTED'
        // pooled common weights
        const N = nA + nB
        let cA = R(0), cB = R(0)
        for (const s of strata) {
          const w = R(s.left.n + s.right.n, N)
          cA = radd(cA, rmul(w, R(s.left.k, s.left.n)))
          cB = radd(cB, rmul(w, R(s.right.k, s.right.n)))
        }
        if (r.common?.[0] !== rs(cA) || r.common?.[1] !== rs(cB)) report('composition-common', { strata })
      }
      if (r.status !== want) report('composition-status', { strata, approved, want, got: r.status })
      else bump('composition-agree')
    }
  }
}

// ---------- 3. equivalence: enumerate every admissible success vector ----------
async function equivalence() {
  const shapes: number[][] = []
  for (let a = 1; a <= 5; a++) for (let b = 1; b <= 5; b++) shapes.push([a, b])
  for (let a = 1; a <= 4; a++) for (let b = a; b <= 4; b++) for (let c = b; c <= 4; c++) shapes.push([a, b, c])
  shapes.push([3, 3, 3, 3], [1, 2, 3, 4], [2, 2, 2, 5])
  for (const ns of shapes)
    for (const [lm, rm] of [
      ['mean_of_group_rates', 'ratio_of_sums'],
      ['ratio_of_sums', 'mean_of_group_rates'],
      ['ratio_of_sums', 'ratio_of_sums'],
    ]) {
      const groups = ns.map((n, i) => ({ id: 'g' + i, n, k: rnd(n + 1) }))
      const a = base({ kind: 'equivalence', groups, leftMethod: lm, rightMethod: rm })
      const { result: r, ok } = await certify(a)
      bump('equivalence')
      if (r.kind === 'invalid') { report('equivalence-invalid', { ns }); continue }
      if (ok !== true) report('equivalence-verifier-rejects-own', { ns, lm, rm })
      const N = ns.reduce((s, x) => s + x, 0), m = ns.length
      const val = (method: string, ks: number[]) =>
        method === 'ratio_of_sums'
          ? R(ks.reduce((s, x) => s + x, 0), N)
          : rmul(R(1, m), ks.reduce((s: R, k, i) => radd(s, R(k, ns[i])), R(0)))
      let differs = false
      const rec = (i: number, ks: number[]) => {
        if (differs) return
        if (i === m) {
          if (rcmp(val(lm, ks), val(rm, ks)) !== 0) differs = true
          return
        }
        for (let k = 0; k <= ns[i]; k++) rec(i + 1, [...ks, k])
      }
      rec(0, [])
      const want = differs ? 'REFUTED' : 'ROBUST'
      if (r.status !== want) report('equivalence-status', { ns, lm, rm, want, got: r.status })
      else bump('equivalence-agree')
      if (r.example) {
        const ks = groups.map((g) => r.example[g.id])
        if (ks.some((k, i) => k < 0 || k > ns[i] || !Number.isInteger(k))) report('equivalence-example-range', { ns })
        if (rcmp(val(lm, ks), val(rm, ks)) === 0) report('equivalence-example-not-counter', { ns })
        if (r.values[0] !== rs(val(lm, ks)) || r.values[1] !== rs(val(rm, ks))) report('equivalence-example-values', { ns })
      }
      const obs = groups.map((g) => g.k)
      if (r.observed[0] !== rs(val(lm, obs)) || r.observed[1] !== rs(val(rm, obs))) report('equivalence-observed', { ns })
    }
}

// ---------- 4. verifier mutation fuzz: every single-leaf change of the result must be rejected ----------
async function verifierFuzz() {
  const models = [
    base({ kind: 'bounded_outcome', left: { k: 45, f: 15, u: 40, n: 100, variableId: 'A' }, right: { k: 60, f: 40, u: 0, n: 100, variableId: 'B' }, operator: 'gt' }),
    base({ kind: 'bounded_outcome', left: { k: 1, f: 1, u: 3, n: 5, variableId: 'A' }, right: { n: 3, d: 5 }, operator: 'eq' }),
    base({ kind: 'composition', strata: [{ id: 'a', left: { k: 9, n: 10 }, right: { k: 80, n: 100 } }, { id: 'b', left: { k: 20, n: 100 }, right: { k: 1, n: 10 } }] }),
    base({ kind: 'equivalence', groups: [{ id: 'a', k: 5, n: 10 }, { id: 'b', k: 50, n: 100 }], leftMethod: 'mean_of_group_rates', rightMethod: 'ratio_of_sums' }),
  ]
  for (const a of models)
    for (const approved of a.model.kind === 'composition' ? [false, true] : [false]) {
      const { cert, ok } = await certify(a, approved)
      assert.equal(ok, true)
      const leaves: (string | number)[][] = []
      const walk = (x: any, path: (string | number)[]) => {
        if (x && typeof x === 'object') for (const k of Object.keys(x)) walk(x[k], [...path, k])
        else leaves.push(path)
      }
      walk(cert.result, [])
      for (const path of leaves) {
        const c = structuredClone(cert) as any
        let o = c.result
        for (const k of path.slice(0, -1)) o = o[k]
        const last = path.at(-1)!
        const v = o[last]
        const alt =
          typeof v === 'number' ? v + 1 : typeof v === 'boolean' ? !v : v === null ? 'x' : typeof v === 'string' && /^-?\d+\/\d+$/.test(v) ? (v === '1/1' ? '0/1' : '1/1') : v + 'x'
        o[last] = alt
        bump('verifier-mutations')
        if (await verifyCertificate(a as any, c, approved)) report('verifier-accepted-mutation', { kind: a.model.kind, path, alt })
      }
      // extra field smuggled into result
      const c2 = structuredClone(cert) as any
      c2.result.note = '統計的に有意'
      if (await verifyCertificate(a as any, c2, approved)) report('extra field',a)
      else bump('extra-field-rejected')
    }
}

await bounded(4000)
await composition(1500)
await equivalence()
await verifierFuzz()
console.log(JSON.stringify(stats, null, 1))
console.log(problems.length ? 'PROBLEMS:\n' + problems.join('\n') : 'NO PROBLEMS')

assert.deepEqual(problems,[])

import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { compile } from '../src/engine'
import { validateProject } from '../src/schema'
import base from '../design/fixtures/02_denominator_correct.json'
// Generated regression corpus, no human-labelled holdout.
const failures = [
  'time',
  'boundary',
  'population',
  'unit',
  'overlap',
  'revision',
  'zero',
  'duplicate',
  'negative',
  'subset',
]
const unknown = [
  'source',
  'definition',
  'cell',
  'coverage',
  'relation',
  'causal',
  'partition',
  'timeBasis',
  'key',
  'population',
]
const records = []
for (const layer of ['inquiry', 'plan']) {
  for (let j = 0; j < (layer === 'plan' ? 60 : 40); j++) {
    for (const expected of ['T', 'F', 'U']) {
      const p = validateProject(structuredClone(base))
      const d = p.datasets[0],
        b = p.plan!.primary,
        i = p.inquiry
      const ids = Array.from({ length: 2 + (j % 7) }, (_, k) => 'G' + j + '-' + k)
      d.rows = ids.map((area, k) => ({
        id: 'row' + k,
        values: { area, participants: String(2 * k + 1), eligible: String(j + k + 16) },
      }))
      for (const s of [i.scope, d.scope, b.scope]) s.geo.ids = [...ids]
      const c = d.columns[1],
        type = j % 10
      const family = expected === 'T' ? 'ordinary' : expected === 'F' ? failures[type] : unknown[type]
      switch (family) {
        case 'time':
          i.scope.time.start = i.scope.time.end = '2023-10-01'
          break
        case 'boundary':
          i.scope.geo.boundaryVersion = 'new'
          break
        case 'population':
          if (expected === 'F') i.numerator.population = 'other'
          else i.numerator.population = null
          break
        case 'unit':
          c.unit = 'household'
          break
        case 'overlap':
          d.partition.disjoint = 'no'
          break
        case 'revision':
          c.definitionRevision = 'never'
          break
        case 'zero':
          d.rows[0].values.eligible = '0'
          break
        case 'duplicate':
          d.rows[1].values.area = ids[0]
          break
        case 'negative':
          d.rows[0].values.participants = '-1'
          break
        case 'subset':
          c.subsetOf = 'other'
          break
        case 'source':
          d.source.status = 'unknown'
          break
        case 'definition':
          c.definitionRevision = null
          break
        case 'cell':
          d.rows[0].values.participants = null
          break
        case 'coverage':
          d.partition.coverage = 'partial'
          break
        case 'relation':
          c.subsetOf = null
          break
        case 'causal':
          i.queryType = 'causal'
          break
        case 'partition':
          d.partition.disjoint = 'unknown'
          break
        case 'timeBasis':
          d.scope.time.definition = null
          break
        case 'key':
          d.key = []
          break
      }
      const z = compile(p)
      const actual = layer === 'inquiry' ? z.feasibility : z.selected.state
      records.push({
        layer,
        j,
        expected,
        family,
        actual,
        reviewer: null,
        split: 'regression',
        reference: 'design/02 R01–11',
      })
    }
  }
}
writeFileSync('evidence/regression.json', JSON.stringify(records, null, 2))
for (const layer of ['inquiry', 'plan']) {
  const rows = records.filter((r) => r.layer === layer)
  for (const t of ['T', 'F', 'U']) {
    const group = rows.filter((r) => r.expected === t)
    console.log(layer, t, 'correct', group.filter((r) => r.actual === t).length, '/', group.length)
  }
}
assert.deepEqual(
  records.filter((r) => r.actual !== r.expected),
  [],
)

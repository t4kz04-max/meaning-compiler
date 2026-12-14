// Regressions adapted from review/ui; only the local static server is reachable.
import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import http from 'node:http'
import assert from 'node:assert/strict'
const root = path.resolve(process.env.MC_WEB || 'dist')
const single = path.resolve(process.env.MC_FILE || 'dist/MeaningCompiler.html')
let generation = 1
const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname
  const file = pathname === '/' ? 'index.html' : pathname.slice(1)
  if (
    !/^(index.html|sw.js|LICENSES.txt|assets\/[a-zA-Z0-9._-]+)$/.test(file) ||
    !fs.existsSync(path.join(root, file))
  )
    return res.writeHead(404).end()
  const body = fs.readFileSync(path.join(root, file))
  res.setHeader(
    'Content-Type',
    { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }[path.extname(file)] ||
      'text/plain',
  )
  res.setHeader('Cache-Control', 'no-store')
  res.end(file === 'sw.js' && generation > 1 ? body + '\n// update ' + generation : body)
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port
const channel = process.argv[2] || 'chrome'
const browser = await chromium.launch({
  channel,
  args: ['--host-resolver-rules=MAP school.test 127.0.0.1', '--no-proxy-server'],
})
const errors = [],
  external = []
const edgeUI = {}
let p
try {
  console.log(channel, browser.version(), path.basename(path.dirname(root)), path.basename(single))
  for (const mode of ['file', 'http', 'offline', 'update']) {
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      locale: 'ja-JP',
      acceptDownloads: true,
    })
    const url =
      mode === 'file'
        ? pathToFileURL(single).href
        : 'http://' + (mode === 'http' ? 'school.test' : '127.0.0.1') + ':' + port + '/'
    ctx.on('request', (r) => {
      // BrowserContext also observes Edge's download flyout when saving notebook JSON.
      const target = new URL(r.url())
      if (channel === 'msedge' && target.protocol === 'edge:' &&
          ['downloads-hub', 'resources', 'fileicon'].includes(target.hostname)) {
        edgeUI[target.hostname] = (edgeUI[target.hostname] || 0) + 1
      } else if (!r.url().startsWith(url)) external.push([mode, r.url(), r.resourceType()])
    })
    if (mode === 'file') await ctx.setOffline(true)
    p = await ctx.newPage()
    p.setDefaultTimeout(7000)
    p.on('pageerror', (e) => errors.push(String(e)))
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push([mode, m.text(), m.location().url])
    })
    p.on('dialog', (d) => d.accept())
    const btn = (name) => p.getByRole('button', { name }).first().click()
    const see = (t) => p.getByText(t).first().waitFor()
    const text = () => p.locator('body').innerText()
    const fit = async () => {
      assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      assert.equal(
        await p
          .locator('input,select')
          .evaluateAll(
            (els) => els.filter((e) => !e.labels?.length && !e.hasAttribute('aria-label')).length,
          ),
        0,
      )
    }
    const shot = async (name) => {
      await fit()
      await p.screenshot({ path: 'evidence/final/' + channel + '/' + name + '.png', fullPage: true })
    }
    const home = () => btn('Meaning Compiler')
    const confirm = async () => {
      await see('未確認の前提が 3')
      for (let j = 0; j < 3; j++) {
        await p.locator('.assumptions input').nth(j).check()
        await see(j + 1 + ' / 3')
      }
    }
    await p.goto(url)
    await see('結論が逆転する体験')
    if (mode === 'offline') {
      await see('オフライン対応')
      await p.waitForFunction(() => !!navigator.serviceWorker.controller)
      await ctx.setOffline(true)
      await p.reload()
      await see('結論が逆転する体験')
      assert.equal(await p.evaluate(() => navigator.onLine), false)
    }
    if (mode === 'update') {
      await see('オフライン対応')
      await p.waitForFunction(() => !!navigator.serviceWorker.controller)
      generation++
      await p.evaluate(async () => {
        const r = await navigator.serviceWorker.ready
        await r.update()
      })
      await see('新版があります')
      await Promise.all([p.waitForEvent('load'), btn('新版を読み込む')])
      await see('オフライン対応')
      await ctx.setOffline(true)
      await p.goto(url + '?test=2')
      await see('結論が逆転する体験')
      console.log('SW update prompt, approved reload, offline query OK')
      await ctx.close()
      continue
    }
    if (mode === 'http') {
      assert.deepEqual(
        await p.evaluate(() => [isSecureContext, typeof crypto.subtle, typeof crypto.randomUUID]),
        [false, 'undefined', 'undefined'],
      )
      await see('暗号化されていません')
    }
    for (const [name, result] of [
      ['結論が逆転する体験', '26.36%'],
      ['未確認の40人', '差の下限と上限'],
      ['偶然の一致', '合成反例'],
      ['分母の違い', '82.73%'],
      ['結合の落とし穴', '同じ親が複数'],
      ['足りない年', '表と問いの時点'],
    ]) {
      await btn(name)
      if (name === '結論が逆転する体験') await shot(mode + '-start')
      if (['結論が逆転する体験', '未確認の40人', '偶然の一致'].includes(name)) await confirm()
      await see(result)
      if (name === '結論が逆転する体験') {
        await btn('層を揃えた問い')
        await see('55%')
        await shot(mode + '-approved')
      }
      await home()
    }
    console.log(mode, '6 demos OK')
    if (mode === 'http') {
      await p.evaluate(() => {
        window.Worker = class {
          constructor() {
            throw Error('disabled')
          }
        }
      })
      await btn('未確認の40人')
      await confirm()
      await see('差の下限と上限')
      await home()
      console.log('insecure HTTP without Worker OK')
      await p.reload()
      await see('結論が逆転する体験')
    }
    const upload = async (buffer, name = 'class.csv') =>
      p.locator('input[type=file]').setInputFiles({ name, mimeType: 'text/csv', buffer })
    const begin = async () => {
      await btn('自分のデータで始める')
      await see('問いを組み立てる')
      assert.doesNotMatch(await text(), /U_UNSUPPORTED|null →|候補なし/)
      await btn('問いを承認')
    }
    await begin()
    const csv = '組,学年,参加,対象\n甲,1,30,40\n甲,2,10,20\n乙,1,5,10\n乙,2,30,80'
    await upload(Buffer.from(csv))
    await see('UTF-8 ／ 4 行')
    await p.getByLabel(/提案/).check()
    await see('推奨は1万行')
    const declarations = p.locator('fieldset input')
    assert.deepEqual(
      await declarations.evaluateAll((els) => els.map((el) => el.value)),
      Array(8).fill(''),
    )
    await btn('確認して登録')
    await see('未宣言なら')
    await btn('出典が参加率')
    if (mode === 'file') {
      await p.setViewportSize({ width: 375, height: 812 })
      await shot('mapping-375')
      await p.setViewportSize({ width: 1280, height: 900 })
    }
    await shot(mode + '-mapping')
    await btn('未確認のまま登録')
    await see('基準日や期間')
    assert.equal(await p.locator('[data-issue=R04U_META]').count(), 1)
    assert.doesNotMatch(await text(), /R04|U_META|null →|Error:/)
    await shot(mode + '-diagnosis')
    await btn('表の宣言を見直す')
    await p.getByLabel('利用条件', { exact: true }).fill('自作合成値')
    await p.getByLabel('宣言の根拠').fill('回帰試験用の合成表')
    await p.getByLabel('基準日', { exact: true }).fill('2026-06-01')
    await p.getByLabel('境界版').fill('2026年度')
    assert.equal(await p.getByLabel('地域単位').inputValue(), '組')
    await btn('宣言を確認して保存')
    await btn('この計画を検証')
    await confirm()
    await see('全体では甲')
    await see('確かに言える')
    await see('66.67%')
    await shot(mode + '-own')
    await p.getByLabel('比較方向').selectOption('lt')
    await see('主張は成立しません')
    await see('確かに言えること')
    await p.locator('.assumptions input').nth(1).uncheck()
    await see('未確認の前提が 1')
    assert.equal(await p.locator('#assumption-1').evaluate((el) => el === document.activeElement), true)
    await p.keyboard.press('Space')
    await see('主張は成立しません')
    await p.getByLabel('比較方向').selectOption('ge')
    await see('確かに言える')
    await p.getByLabel('結論カード').selectOption('bounded_outcome')
    await confirm()
    await see('欠測はありません')
    assert.doesNotMatch(await text(), /仮想例 ｜/)
    await btn('探究ノートへ')
    await see('甲 − 乙 の差')
    await p.getByLabel(/自分の考察/).fill('合成データによる保存テスト')
    await shot(mode + '-note')
    const download = p.waitForEvent('download')
    await btn('履歴・証拠付き')
    const saved = JSON.parse(fs.readFileSync(await (await download).path(), 'utf8'))
    assert.equal(saved.reflection, '合成データによる保存テスト')
    assert.equal(saved.audit.certificate.result.status, 'ROBUST')
    assert.equal(saved.audit.certificate.engine, '2.0.0')
    assert.equal(saved.record.engine, '2.0.0')
    for (const kind of ['cert', 'data']) {
      const bad = structuredClone(saved)
      if (kind === 'cert') bad.audit.certificate.result.note = '統計的に有意'
      else bad.current.entry.p.datasets[0].rows[0].values.k = '0'
      await home()
      await upload(Buffer.from(JSON.stringify(bad)), 'edited.json')
      await see('証拠の不一致')
      await see('情報不足')
    }
    await home()
    await begin()
    await upload(Buffer.from([255, 255]))
    await see('保存し直してください')
    const sjis = Buffer.from([
      0x91, 0x67, 44, 0x8e, 0x51, 0x89, 0xc1, 44, 0x91, 0xce, 0x8f, 0xdb, 13, 10, 65, 44, 57, 44, 49, 48,
      13, 10, 66, 44, 56, 44, 49, 48,
    ])
    await upload(sjis, 'excel.csv')
    await see('Shift_JIS ／ 2 行')
    await p.getByLabel(/提案/).check()
    await btn('出典が参加率')
    await btn('確認して登録')
    await see('境界版が必要')
    await p.getByLabel('利用条件', { exact: true }).fill('教材用合成値')
    await p.getByLabel('基準日', { exact: true }).fill('2026-06-01')
    await p.getByLabel('境界版').fill('2026年度')
    await shot(mode + '-sjis')
    await btn('確認して登録')
    await btn('この計画を検証')
    await confirm()
    await see('90% 〜 90%')
    await p.locator('#bound-condition').selectOption('lt')
    await see('主張は成立しません')
    await see('A の割合 ≥ B の割合')
    assert.doesNotMatch(await text(), /出典未確認/)
    console.log(mode, 'UTF-8, Shift_JIS, repair, direction, notebook JSON, data and cert tamper OK')
    await home()
    await begin()
    const multi = '組,学年,参加,対象\n除外,1,0,99\n甲,1,1,2\n甲,2,3,4\n乙,1,2,3\n乙,2,2,3'
    await upload(Buffer.from(multi))
    await p.getByLabel(/提案/).check()
    await btn('未確認のまま登録')
    await see('異なる2群を選択')
    await p.getByLabel('左の群').selectOption('甲')
    assert.equal(await p.getByLabel('右の群').locator('option[value="甲"]').isDisabled(), true)
    await p.getByLabel('右の群').selectOption('乙')
    assert.equal(await p.getByRole('alert').count(), 0)
    await see('比較対象外の1群 ｜ 「除外」')
    await btn('出典が参加率')
    await p.getByLabel('利用条件', { exact: true }).fill('試験用合成表')
    await p.getByLabel('基準日', { exact: true }).fill('2026-04-01')
    await p.getByLabel('境界版').fill('年度')
    await shot(mode + '-pair')
    await btn('確認して登録')
    await btn('この計画を検証')
    await confirm()
    await see('全体では同率です。')
    await see('比較対象外の1群 ｜ 「除外」')
    assert.doesNotMatch(await text(), /すべて同率/)
    for (const selector of ['.legend', '.stack > span']) {
      assert.match(await p.locator(selector).first().textContent(), /#1\s*「1」\s*33.33%/)
    }
    await shot(mode + '-tie')
    await btn('層を揃えた問い')
    await see('場合によって結論が変わる')
    await btn('探究ノートへ')
    await see('比較対象外の1群 ｜ 「除外」')
    const multiDownload = p.waitForEvent('download')
    await btn('履歴・証拠付き')
    const compared = JSON.parse(fs.readFileSync(await (await multiDownload).path(), 'utf8'))
    assert.equal(compared.current.entry.p.datasets[0].rows.length, 5)
    assert.deepEqual(compared.audit.certificate.result.range, ['-1/6', '1/12'])
    assert.equal(compared.audit.a.prerequisites.evidence.length, 4)
    await home()
    await btn('自分のデータで始める')
    await p.getByLabel('問いの種類').selectOption('comparison')
    await btn('問いを承認')
    await upload(Buffer.from('組,参加,対象\n甲,1,2\n乙,2,3\n丙,1,3'))
    await p.getByLabel('左の群').selectOption('丙')
    await p.getByLabel('右の群').selectOption('甲')
    await see('比較対象外の1群 ｜ 「乙」')
    await btn('未確認のまま登録')
    await see('列の宣言と根拠を確認')
    await btn('この計画を検証')
    await confirm()
    await see('情報不足')
    await see('比較対象外の1群 ｜ 「乙」')
    await btn('探究ノートへ')
    const pendingFile = p.waitForEvent('download')
    await btn('履歴・証拠付き')
    const pending = JSON.parse(fs.readFileSync(await (await pendingFile).path(), 'utf8'))
    assert.equal(pending.audit, null)
    assert.equal(pending.record.selected.state, 'U')
    assert.equal(pending.record.feasibility, 'U')
    for (const column of pending.current.entry.p.datasets[0].columns.filter((c) => c.role === 'measure'))
      assert.deepEqual(
        [column.measure, column.population, column.unit, column.definitionRevision],
        [null, null, null, null],
      )
    console.log(mode, '3-group selection via both paths, scope, numeric labels, M01, undeclared OK')
    if (mode === 'file') {
      await home()
      await begin()
      await upload(Buffer.from('組,参加,対象\n甲, 1,2\n\n乙,2,3\n,,'))
      await see('行目は空行')
      await p.getByLabel(/すべてのセルが空/).check()
      await see('UTF-8 ／ 2 行')
      assert.equal(await p.getByLabel('地域単位').inputValue(), '組')
      await btn('未確認のまま登録')
      await see('前後の空白は読込設定')
      if (!(await p.getByLabel(/数値の前後の空白/).isVisible())) await p.getByText('読込設定 ｜').click()
      await p.getByLabel(/数値の前後の空白/).check()
      await p.getByLabel('利用条件', { exact: true }).fill('授業用合成値')
      await p.getByLabel('基準日', { exact: true }).fill('2026-06-01')
      await p.getByLabel('境界版').fill('2026年度')
      await btn('出典が参加率')
      await p.getByLabel('定義版', { exact: true }).first().fill('v2')
      await btn('確認して登録')
      await see('指標か定義版が異なります')
      await p.getByRole('button', { name: /2\s*データ/ }).click()
      await upload(Buffer.from('組,参加,対象\n甲,1,2\n乙,2,3'), 'replacement.csv')
      await see('UTF-8 ／ 2 行')
      await p.getByLabel('利用条件', { exact: true }).first().fill('授業用合成値')
      await p.getByLabel('基準日', { exact: true }).first().fill('2026-06-01')
      await p.getByLabel('境界版').first().fill('2026年度')
      await btn('出典が参加率')
      await btn('確認して登録')
      await see('replacement.csv ／ 参加')
      await btn('この計画を検証')
      await confirm()
      await see('合成反例')
      console.log(
        'Blank rows, decimal whitespace, independent revision mismatch and replacement plan OK',
      )
    }
    await ctx.close()
  }
  assert.deepEqual(external, [])
  assert.deepEqual(errors, [])
  console.log({ errors, external, edgeUI })
} catch (e) {
  console.log(errors, external, p && !p.isClosed() ? (await p.locator('body').innerText()).slice(-1200) : '')
  throw e
} finally {
  await browser.close()
  server.close()
}

import { chromium } from 'playwright'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const server = await preview({
  build: { outDir: process.env.MC_WEB || 'dist' },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
})
const origin = 'http://127.0.0.1:4173'
let browser
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  console.log(browser.version())
  const context = await browser.newContext({
    viewport: { width: 1440, height: 980 },
    acceptDownloads: true,
  })
  const p = await context.newPage(),
    errors = [],
    external = []
  context.on('request', (r) => {
    if (!r.url().startsWith(origin + '/')) external.push(r.url())
  })
  p.on('pageerror', (e) => errors.push(String(e)))
  p.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text())
  })
  p.on('requestfailed', (r) => console.log(r.url(), r.failure()))
  p.setDefaultTimeout(12000)
  p.on('dialog', (d) => d.accept())
  const btn = (s) => p.getByRole('button', { name: s }).first().click()
  const see = (s) => p.getByText(s, { exact: false }).first().waitFor()
  const home = () => btn('Meaning Compiler')
  const file = (name, text) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) })
  const fit = async () =>
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  // Hold a real old response, then deliver it after the next revision.
  await p.addInitScript(() => {
    const Real = window.Worker
    window.Worker = class extends Real {
      set onmessage(fn) {
        super.onmessage = (e) => {
          if (window.holdNext) {
            window.holdNext = false
            window.releaseOld = () => fn(e)
          } else fn(e)
        }
      }
    }
  })
  const confirmAssumptions = async () => {
    const boxes = p.locator('.assumptions input')
    for (let j = 0; j < 3; j++) {
      await boxes.nth(j).check()
      await see(j + 1 + ' / 3')
    }
  }
  await p.goto(origin)
  await see('オフライン対応')
  await p.screenshot({ path: 'evidence/final/home.png', fullPage: true })
  await context.setOffline(true)
  await p.reload()
  await p.goto(origin + '/?class=2')
  await see('結論が逆転する体験')
  await p.getByRole('button', { name: '結論が逆転する体験' }).press('Enter')
  await see('未確認の前提が 3')
  await confirmAssumptions()
  await see('26.36%')
  await see('大小が逆転')
  await fit()
  await p.evaluate(() => (window.holdNext = true))
  await btn('層を揃えた問い')
  await p.waitForFunction(() => !!window.releaseOld)
  await btn('中断')
  await see('検査を中断しました')
  await btn('前版を復元')
  await see('26.36%')
  await p.evaluate(() => window.releaseOld())
  assert.equal(await p.getByText('55%', { exact: true }).count(), 0)
  await see('全体ではB')
  console.log('A24 held response, cancellation, revision restore OK')
  await btn('層を揃えた問い')
  await see('55%')
  await see('主張は成立しません')
  await see('どの共通の構成比でもA の割合は B より高い')
  assert.equal(await p.locator('.legend').count(), 4)
  await p.screenshot({ path: 'evidence/final/composition.png', fullPage: true })
  await btn('端末に保存')
  await see('この端末に保存しました')
  await btn('探究ノートへ')
  await p.emulateMedia({ media: 'print' })
  await see('結論と変更の記録')
  await see('A − B の差')
  const pdf = await p.pdf({ format: 'A4', printBackground: true })
  assert(pdf.length > 10000)
  await p.emulateMedia({ media: 'screen' })
  const dl = p.waitForEvent('download')
  await btn('履歴・証拠付き')
  const raw = fs.readFileSync(await (await dl).path(), 'utf8')
  const load = async (text) => {
    await home()
    await p.locator('input[type=file]').setInputFiles(file('test.json', text))
  }
  await load(raw)
  await see('55%')
  const altered = JSON.parse(raw)
  altered.audit.certificate.result.strata[0].a = '0/1'
  await load(JSON.stringify(altered))
  await see('証拠の不一致')
  await see('情報不足')
  await home()
  await p.getByRole('button', { name: /版7/ }).first().click()
  await see('55%')
  console.log('offline reload, keyboard, approval, IndexedDB, JSON, tamper, print OK')
  await p.setViewportSize({ width: 360, height: 800 })
  for (const [name, expected] of [
    ['未確認の40人', '16 人'],
    ['偶然の一致', '合成反例'],
    ['分母の違い', '82.73%'],
    ['結合の落とし穴', '同じ親が複数'],
    ['足りない年', '表と問いの時点'],
  ]) {
    await home()
    await btn(name)
    if (['未確認の40人', '偶然の一致'].includes(name)) await confirmAssumptions()
    await see(expected)
    if (['分母の違い', '結合の落とし穴', '足りない年'].includes(name)) {
      await see('計算方法を検査')
      assert.doesNotMatch(
        await p.locator('body').innerText(),
        /participant_count|eligible_count|synthetic-v1|cities-|schools-|participation-|情報不足/,
      )
    }
    await p.screenshot({ path: 'evidence/final/' + name + '.png', fullPage: true })
    await fit()
    if (name === '未確認の40人') {
      await p.locator('input[type=range]').press('End')
      await see('40 人と仮定')
      await btn('仮想例をノート')
      await see('40 人と仮定')
      await p.screenshot({ path: 'evidence/final/mobile.png', fullPage: true })
    }
    if (name === '偶然の一致') {
      await btn('等分母を試す')
      await confirmAssumptions()
      await see('すべての成功数で値が一致')
    }
    if (name === '結合の落とし穴') await see('草案　100')
    if (name === '分母の違い' || name === '結合の落とし穴') {
      await btn('適合案')
      await see('検査済みの観測結果')
    }
    if (name === '足りない年') {
      await btn('問い・ロック')
      await p.getByRole('checkbox', { name: '時点' }).uncheck()
      await btn('問いを承認')
      await btn('変更を承認')
      await see('82.73%')
    }
    console.log(name, 'OK')
  }
  await home()
  await btn('自分のデータ')
  await btn('問いを承認')
  await p
    .locator('input[type=file]')
    .setInputFiles(file('data.csv', '地域,参加者,対象者,備考\nX,3,6,<img src=x>\nY,8,16,=1+2'))
  await see('<img src=x>')
  await btn('出典が参加率')
  await p.getByLabel('利用条件', { exact: true }).fill('自己作成')
  await p.locator('input[type=date]').fill('2023-04-01')
  await p.getByLabel('境界版').fill('v2')
  await btn('確認して登録')
  await btn('この計画を検証')
  await confirmAssumptions()
  await see('合成反例')
  assert.equal(await p.locator('img').count(), 0)
  await fit()
  await btn('探究ノートへ')
  await see('自己作成')
  await p.setViewportSize({ width: 320, height: 700 })
  await fit()
  console.log('CSV to note OK')
  await home()
  await btn('自分のデータ')
  await p.getByLabel('問いの種類').selectOption('comparison')
  await btn('問いを承認')
  await p
    .locator('input[type=file]')
    .setInputFiles(
      file('ratio.csv', '組,参加,母数,未確認\\n甲,31,50,10\\n乙,30,50,0'.replaceAll('\\n', '\n')),
    )
  await p.getByLabel('利用条件', { exact: true }).fill('自己作成')
  await p.locator('input[type=date]').fill('2022-01-01')
  await p.getByLabel('境界版').fill('v2')
  await p.getByLabel('未確認数（任意）').selectOption('3')
  await btn('出典が参加率')
  await btn('確認して登録')
  await btn('この計画を検証')
  await confirmAssumptions()
  await see('仮定下で確かに言える')
  await see('62% 〜 82%')
  await fit()
  console.log('custom bounded comparison OK')
  console.log({ errors, external })
  assert.deepEqual(errors, [])
  assert.deepEqual(external, [])
} catch (e) {
  console.log((await browser?.contexts()[0]?.pages()[0]?.locator('body').innerText())?.slice(-1400))
  throw e
} finally {
  await browser?.close()
  server.httpServer.close()
}

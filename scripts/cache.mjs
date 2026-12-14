import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
const file = 'dist/index.html'
writeFileSync(
  file,
  readFileSync(file, 'utf8').replace(
    '<head>',
    `<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'">`,
  ),
)
// Inline the bundled module with a CSP hash. file: uses the main thread.
const html = readFileSync(file, 'utf8')
const script = /<script type="module" crossorigin src="(\.\/assets\/[^"]+)"><\/script>/
const style = /<link rel="stylesheet" crossorigin href="(\.\/assets\/[^"]+)">/
const asset = (pattern) =>
  readFileSync('dist/' + html.match(pattern)[1], 'utf8').replaceAll('\r\n', '\n')
const js = asset(script),
  css = asset(style)
if (/<\/script/i.test(js) || /<\/style/i.test(css)) throw Error('Unsafe inline delimiter')
const digest = createHash('sha256').update(js).digest('base64')
const single = html
  .replace('<html lang=', '<html data-single lang=')
  .replace(
    "script-src 'self'; worker-src 'self'",
    "script-src 'sha256-" + digest + "'; worker-src 'none'",
  )
  .replace(script, () => '<script type="module">' + js + '</script>')
  .replace(style, () => '<style>' + css + '</style>')
  .replace(
    '</body>',
    () => '<!--' + readFileSync('dist/LICENSES.txt', 'utf8').replaceAll('--', '—') + '--></body>',
  )
writeFileSync('dist/MeaningCompiler.html', single)
const files = [
  './',
  './index.html',
  './LICENSES.txt',
  ...readdirSync('dist/assets').map((f) => './assets/' + f),
]
const version = createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 16)
writeFileSync(
  'dist/sw.js',
  `
const prefix='meaning:'+self.registration.scope+':',name=prefix+'${version}'
self.addEventListener('install',e=>e.waitUntil(caches.open(name).then(c=>c.addAll(${JSON.stringify(files)}))))
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 for(const k of await caches.keys())if(k.startsWith(prefix)&&k!==name)await caches.delete(k)
 await clients.claim()
})()))
self.addEventListener('message',e=>{if(e.data==='activate')e.waitUntil(self.skipWaiting())})
self.addEventListener('fetch',e=>{
 const req=e.request
 if(req.method!=='GET'||!req.url.startsWith(self.registration.scope))return e.respondWith(Response.error())
 const target=req.mode==='navigate'?'./':req
 e.respondWith(caches.open(name).then(c=>c.match(target,{ignoreVary:true})).then(r=>r||Response.error()))
})
`,
)

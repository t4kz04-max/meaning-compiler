import fs from 'node:fs'
const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'))
let out =
  '# 依存ライセンス\n\n実行時に同梱する React、React DOM、scheduler のライセンス本文は末尾に記載。制作時依存には他環境用の任意パッケージも含む。\n\n'
for (const [path, p] of Object.entries(lock.packages))
  if (path)
    out +=
      '- ' + path.replace('node_modules/', '') + ' ' + p.version + ' — ' + (p.license || '要確認') + '\n'
for (const mod of ['react', 'react-dom', 'scheduler'])
  out += '\n## ' + mod + '\n\n' + fs.readFileSync('node_modules/' + mod + '/LICENSE', 'utf8') + '\n'
fs.writeFileSync('LICENSES.md', out.trimEnd() + '\n')
if (fs.existsSync('dist')) fs.writeFileSync('dist/LICENSES.txt', out)

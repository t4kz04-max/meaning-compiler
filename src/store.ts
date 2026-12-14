import { validateEntry, type Run } from './run'
import type { Entry } from './data'
import { maxBytes } from './data'
import { validateProject } from './schema'
import { initial } from './data'
export type Snapshot = { reflection?: string; entry: Entry; reason: string; date: string }
export type Archive = {
  reflection?: string
  version: 'MC2'
  current: Snapshot
  history: Snapshot[]
  audit?: Run['audit']
  inputHash?: string
  record?: unknown
}
export function restore(x: any): Archive {
  if (x?.schemaVersion)
    return {
      version: 'MC2',
      current: {
        entry: { p: validateProject(x), settings: { ...initial } },
        reason: 'v1 読み込み',
        date: new Date().toISOString(),
      },
      history: [],
    }
  if (x?.version !== 'MC2' || !Array.isArray(x.history)) throw Error('未対応の保存形式')
  for (const record of [x, ...x.history, x.current]) {
    if (record.reflection !== undefined && typeof record.reflection !== 'string')
      throw Error('考察の形式を確認してください')
  }
  for (const s of [...x.history, x.current]) {
    validateEntry(s.entry)
    if (typeof s.date !== 'string' || typeof s.reason !== 'string') throw Error('履歴形式エラー')
  }
  return x
}
export function database(
  action: 'add' | 'get' | 'list' | 'delete',
  key = '',
  data?: Archive,
): Promise<any> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('meaning-2', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('projects')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result,
        tx = db.transaction('projects', 'readwrite'),
        s = tx.objectStore('projects')
      const req =
        action === 'list'
          ? s.getAllKeys()
          : action === 'add'
            ? s.add(data, key)
            : action === 'delete'
              ? s.delete(key)
              : s.get(key)
      tx.oncomplete = () => resolve(req.result)
      tx.onabort = () => reject(tx.error)
      db.close()
    }
  })
}
export function download(x: unknown, name: string) {
  const blob = new Blob([JSON.stringify(x)], { type: 'application/json' })
  if (blob.size > maxBytes) throw Error('25 MiB を超えます。履歴なし、または入力のみで保存してください')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}

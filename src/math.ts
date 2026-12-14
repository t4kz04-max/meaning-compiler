export type Q = string
export function q(a: number | bigint, b: number | bigint = 1): Q {
  let n = BigInt(a),
    d = BigInt(b)
  if (!d) throw Error('E_ZERO_DENOM')
  if (d < 0n) {
    n = -n
    d = -d
  }
  let x = n < 0 ? -n : n,
    y = d
  while (y) [x, y] = [y, x % y]
  return n / x + '/' + d / x
}
export const zero = q(0)
export function dec(s: string) {
  if (!/^[+-]?\d+(\.\d+)?$/.test(s) || s.length > 256) throw Error('数値の形式・桁数を確認してください')
  return q(BigInt(s.replace('.', '')), 10n ** BigInt(s.split('.')[1]?.length || 0))
}
export const pair = (x: Q) => x.split('/').map(BigInt)
export function add(x: Q, y: Q) {
  const [a, b] = pair(x),
    [c, d] = pair(y)
  return q(a * d + c * b, b * d)
}
export function mul(x: Q, y: Q) {
  const [a, b] = pair(x),
    [c, d] = pair(y)
  return q(a * c, b * d)
}
export function div(x: Q, y: Q) {
  const [c, d] = pair(y)
  return mul(x, q(d, c))
}
export const sub = (x: Q, y: Q) => add(x, mul(y, q(-1)))
export const sign = (x: Q) => (x === zero ? 0 : x.startsWith('-') ? -1 : 1)
export const cmp = (x: Q, y: Q) => sign(sub(x, y))
export const sum = (xs: Q[]) => xs.reduce(add, zero)
export function fmt(x: Q | null | undefined, unit = '%') {
  if (!x) return '未確認'
  const [n, d] = pair(x),
    v = ((n < 0 ? -n : n) * (unit ? 10000n : 100n) + d / 2n) / d
  if (v === 0n && n !== 0n)
    return n < 0n ? '−0.01' + unit + 'より大きく0未満' : '0より大きく0.01' + unit + '未満'
  return (n < 0 ? '-' : '') + v / 100n + (v % 100n ? '.' + String(v % 100n).padStart(2, '0') : '') + unit
}
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  )
}
import { sha256 } from './sha256'
export const uid = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, '0')).join('')
export async function hash(x: unknown) {
  const buf = x instanceof ArrayBuffer ? x : new TextEncoder().encode(canonical(x))
  return Array.from(
    crypto.subtle
      ? new Uint8Array(await crypto.subtle.digest('SHA-256', buf))
      : sha256(new Uint8Array(buf)),
    (v) => v.toString(16).padStart(2, '0'),
  ).join('')
}

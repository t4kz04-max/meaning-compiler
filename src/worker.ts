import { run } from './run'
self.onmessage = async ({ data: { job, entry, prior } }) => {
  try {
    postMessage({ job, result: await run(entry, prior) })
  } catch (e) {
    postMessage({ job, error: String(e) })
  }
}

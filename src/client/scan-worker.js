importScripts('scan-core.js')

let cancelled = new Set()

self.onmessage = event => {
  const { id, action, imageData, width, height } = event.data
  if (action === 'cancel') {
    cancelled.add(id)
    return
  }
  if (action !== 'analyse') return
  try {
    if (cancelled.has(id)) return cancelled.delete(id)
    const analysis = self.ScanCore.analysePixels(imageData, width, height)
    if (!cancelled.has(id)) self.postMessage({ id, ok: true, analysis })
    cancelled.delete(id)
  } catch (error) {
    self.postMessage({ id, ok: false, error: error?.message || 'ANALYSIS_FAILED' })
  }
}

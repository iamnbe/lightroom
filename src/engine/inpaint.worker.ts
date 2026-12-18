import { inpaint } from './inpaint'

self.onmessage = (e: MessageEvent<{ rgba: Uint8ClampedArray; w: number; h: number; mask: Uint8Array }>) => {
  const { rgba, w, h, mask } = e.data
  try {
    const out = inpaint(rgba, w, h, mask)
    ;(self as unknown as Worker).postMessage({ out }, [out.buffer])
  } catch (err) {
    ;(self as unknown as Worker).postMessage({ error: (err as Error).message })
  }
}

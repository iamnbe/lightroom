import react from '@vitejs/plugin-react'
import { cpSync, existsSync, mkdirSync } from 'node:fs'
import { defineConfig } from 'vite'

// Serve MediaPipe's WebAssembly from our own origin so AI selection works
// offline once cached and doesn't depend on a third-party CDN.
const wasmSrc = 'node_modules/@mediapipe/tasks-vision/wasm'
const wasmDst = 'public/mediapipe'
if (existsSync(wasmSrc)) {
  mkdirSync(wasmDst, { recursive: true })
  for (const f of ['vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm']) cpSync(`${wasmSrc}/${f}`, `${wasmDst}/${f}`)
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // these ship WebAssembly next to their JS (new URL(..., import.meta.url)); pre-bundling breaks that
  optimizeDeps: { exclude: ['libraw-wasm', 'heic-to', 'onnxruntime-web'] },
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 4000 },
})

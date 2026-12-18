import react from '@vitejs/plugin-react'
import { cpSync, existsSync, mkdirSync } from 'node:fs'
import { defineConfig } from 'vite'

// Serve MediaPipe's WebAssembly from our own origin so subject selection works
// offline once cached and doesn't depend on a third-party CDN.
const wasmSrc = 'node_modules/@mediapipe/tasks-vision/wasm'
const wasmDst = 'public/mediapipe'
if (existsSync(wasmSrc)) {
  mkdirSync(wasmDst, { recursive: true })
  for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) cpSync(`${wasmSrc}/${f}`, `${wasmDst}/${f}`)
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
})

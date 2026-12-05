import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const ocrFiles = {
  'worker.min.js': ['tesseract.js/dist/worker.min.js', 'text/javascript'],
  'tesseract-core-lstm.wasm.js': ['tesseract.js-core/tesseract-core-lstm.wasm.js', 'text/javascript'],
  'eng.traineddata.gz': ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'application/octet-stream'],
}

// Keep the OCR worker and its model on the same origin as the app.
function localOcrAssets() {
  const read = (path) => readFileSync(resolve('node_modules', path))
  return {
    name: 'local-ocr-assets',
    configureServer(server) {
      server.middlewares.use('/ocr', (req, res, next) => {
        const name = req.url?.slice(1).split('?')[0]
        if (!Object.hasOwn(ocrFiles, name)) return next()
        const asset = ocrFiles[name]
        res.setHeader('Content-Type', asset[1])
        res.end(read(asset[0]))
      })
    },
    generateBundle() {
      for (const [file, [path]] of Object.entries(ocrFiles)) {
        this.emitFile({ type: 'asset', fileName: 'ocr/' + file, source: read(path) })
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), localOcrAssets()],
  optimizeDeps: { include: ['tesseract.js', 'three', 'three/addons/controls/OrbitControls.js'] },
})

import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { defineConfig } from 'vite'

/** 자료 전체의 지문. 주소 끝에 붙여, 새로 올린 뒤에 브라우저에 남은 옛 자료와 섞이지 않게 한다 */
const dataVersion = () => {
  const root = new URL('./public/data/', import.meta.url)
  const hash = createHash('sha256')
  for (const f of readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => `${e.parentPath}/${e.name}`)
    .sort())
    hash.update(f.slice(root.pathname.length)).update(readFileSync(f))
  return hash.digest('hex').slice(0, 10)
}

export default defineConfig(({ command }) => ({
  define: { 'import.meta.env.VITE_DATA_VERSION': JSON.stringify(command === 'build' ? dataVersion() : '') },
  base: './',
  server: { port: 5390, strictPort: true, host: '127.0.0.1', hmr: false },
  preview: { port: 5391, strictPort: true, host: '127.0.0.1' },
  build: { target: 'esnext', chunkSizeWarningLimit: 3000 },
  worker: { format: 'es' },
  // 처음 쓰일 때 따로 묶이면 three의 조각이 두 벌 실려 셰이더 조립이 깨진다. 미리 함께 묶는다
  optimizeDeps: {
    include: [
      'three/webgpu',
      'three/tsl',
      'three/addons/csm/CSMShadowNode.js',
      'three/addons/lighting/ClusteredLighting.js',
      'three/addons/tsl/display/BloomNode.js',
      'three/addons/tsl/display/FXAANode.js',
      'three/addons/tsl/display/GTAONode.js',
      'three/addons/tsl/display/ReprojectedBeautyNode.js',
      'three/addons/tsl/display/SSGINode.js',
      'three/addons/tsl/display/SSRNode.js',
      'three/addons/tsl/display/TRAANode.js',
    ],
  },
}))

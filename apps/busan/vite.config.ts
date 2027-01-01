import { defineConfig } from 'vite'
import { dataVersion, releaseData } from './tools/release-data'

/** 갈래별 작업 공간(tools/worktree.sh)은 포트를 달리해 함께 뜬다 */
const port = Number(process.env.BUSAN_PORT ?? 5178)

export default defineConfig(({ command }) => ({
  base: './',
  define: { 'import.meta.env.VITE_DATA_VERSION': JSON.stringify(command === 'build' ? dataVersion() : '') },
  plugins: [releaseData()],
  // node_modules를 여러 작업 공간이 함께 쓰므로 미리 묶은 의존성은 공간마다 따로 둔다
  cacheDir: '.vite-cache',
  server: { port, strictPort: true, host: '127.0.0.1', hmr: false, fs: { allow: ['..'] } },
  preview: { port: port + 1, strictPort: true, host: '127.0.0.1' },
  // 처음부터 한꺼번에 묶는다. 화면 효과가 늦게 발견되면 서버가 도중에 다시 묶어 three가 두 벌이 되고 셰이더가 깨진다(HMR을 꺼서 저절로 새로 고치지 않는다)
  optimizeDeps: {
    include: [
      'three',
      'three/webgpu',
      'three/tsl',
      'three/addons/csm/CSMShadowNode.js',
      ...['Bloom', 'GTAO', 'GaussianBlur', 'SSGI', 'SSR', 'TAAU'].map((n) => `three/addons/tsl/display/${n}Node.js`),
    ],
  },
  build: { target: 'esnext', chunkSizeWarningLimit: 3000, copyPublicDir: false },
  worker: { format: 'es' },
}))

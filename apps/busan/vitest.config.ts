import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // 교통 모의 시험은 굽기와 함께 돌 때 기본 5초를 넘긴다. 계산이 무거운 것이지 멈춘 것이 아니다
    testTimeout: 60_000,
    include: ['src/**/*.test.ts', 'tools/**/*.test.ts'],
    environment: 'node',
  },
})

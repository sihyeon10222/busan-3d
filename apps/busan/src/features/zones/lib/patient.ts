/** 한꺼번에 백 개 넘는 파일을 받다 보면 하나가 끊기기도 한다. 하나 때문에 구역 전체를 버리지 않게 다시 받는다. */
export const patient = async <T>(get: () => Promise<T>, tries = 4): Promise<T> => {
  for (let i = 1; ; i++) {
    try {
      return await get()
    } catch (e) {
      if (i >= tries) throw e
      await new Promise((r) => setTimeout(r, 300 * i * i))
    }
  }
}

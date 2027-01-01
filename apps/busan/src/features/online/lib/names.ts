const NAMES = ['갈매기', '고등어', '돌고래', '멸치', '문어', '해파리', '거북이', '물개', '가오리', '소라게', '펭귄', '복어']

/** 번호마다 정해진 이름과 색. 글자를 직접 받지 않아 남에게 보일 말을 걸러 낼 일이 없다 */
export const nameOf = (id: number) => `${NAMES[id % NAMES.length]} ${id % 1000}`
export const hueOf = (id: number) => (id * 137.5) % 360

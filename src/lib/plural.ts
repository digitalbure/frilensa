/** "1 business", "2 businesses", "0 businesses". Use everywhere a count is shown next to a noun. */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

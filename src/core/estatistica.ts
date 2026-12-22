/** Percentil pelo posto mais próximo: devolve sempre um valor observado, sem inventar um intermediário. */
export function percentil(valores: number[], p: number): number | null {
  if (!valores.length) return null
  const o = [...valores].sort((a, b) => a - b)
  return o[Math.max(0, Math.ceil((p / 100) * o.length) - 1)]!
}
export const mediana = (v: number[]) => percentil(v, 50)

const DIA = 86_400_000
export interface Etapa { id: number; nome: string; chance: number; paradoDias: number }
export interface Cartao { id: number; etapaId: number; valor: number; status: 'aberto' | 'ganho' | 'perdido'; movidoEm: number }

/** Nova ordem da etapa de destino, com o cartão no índice pedido (contado sem ele). */
export function encaixar(ids: number[], id: number, indice: number): number[] {
  const sem = ids.filter((x) => x !== id)
  const i = Math.max(0, Math.min(sem.length, indice))
  return [...sem.slice(0, i), id, ...sem.slice(i)]
}
export const parado = (c: Cartao, e: Etapa, agora: number) => c.status === 'aberto' && agora - c.movidoEm >= e.paradoDias * DIA

export function resumir(cartoes: Cartao[], etapas: Etapa[]) {
  const abertos = cartoes.filter((c) => c.status === 'aberto')
  const colunas = etapas.map((e) => {
    const c = abertos.filter((x) => x.etapaId === e.id)
    const total = c.reduce((s, x) => s + x.valor, 0)
    return { etapaId: e.id, quantos: c.length, total, previsto: Math.round((total * e.chance) / 100) }
  })
  const ganhos = cartoes.filter((c) => c.status === 'ganho')
  const fechados = cartoes.length - abertos.length
  return {
    colunas,
    total: colunas.reduce((s, c) => s + c.total, 0),
    previsto: colunas.reduce((s, c) => s + c.previsto, 0),
    ganho: ganhos.reduce((s, c) => s + c.valor, 0),
    /** Null sem nenhum fechamento: 0% diria outra coisa. */
    conversao: fechados ? ganhos.length / fechados : null,
  }
}

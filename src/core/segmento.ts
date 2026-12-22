import type { CanalId } from './canais.ts'

const DIA = 86_400_000
export interface Filtro {
  canal?: CanalId
  uf?: string
  categoria?: string
  gastoMin?: number
  /** Última compra há pelo menos tantos dias. Quem nunca comprou não entra. */
  semComprarHa?: number
  /** Comprou nos últimos tantos dias. */
  comprouEm?: number
}
export interface Contato {
  id: number
  email: string | null
  uf: string
  saiuEm: number | null
  conversaAberta: boolean
  ultimaCampanhaEm: number | null
  compras: { em: number; total: number; canal: CanalId; categoria: string }[]
}
export type Motivo = 'saiu' | 'sem_email' | 'em_atendimento' | 'recente'
export const DESCANSO_CAMPANHA_DIAS = 7

function noFiltro(c: Contato, f: Filtro, agora: number): boolean {
  if (f.uf && c.uf !== f.uf) return false
  // Canal e categoria precisam bater na mesma compra.
  if ((f.canal || f.categoria) && !c.compras.some((p) => (!f.canal || p.canal === f.canal) && (!f.categoria || p.categoria === f.categoria))) return false
  if (f.gastoMin && c.compras.reduce((s, p) => s + p.total, 0) < f.gastoMin) return false
  if (f.semComprarHa || f.comprouEm) {
    if (!c.compras.length) return false
    const idade = agora - Math.max(...c.compras.map((p) => p.em))
    if (f.semComprarHa && idade < f.semComprarHa * DIA) return false
    if (f.comprouEm && idade > f.comprouEm * DIA) return false
  }
  return true
}

/** O pedido de saída vem antes de qualquer outro motivo, para a contagem dele nunca ficar escondida. */
function impedimento(c: Contato, agora: number): Motivo | null {
  if (c.saiuEm !== null) return 'saiu'
  if (!c.email) return 'sem_email'
  if (c.conversaAberta) return 'em_atendimento'
  if (c.ultimaCampanhaEm !== null && agora - c.ultimaCampanhaEm < DESCANSO_CAMPANHA_DIAS * DIA) return 'recente'
  return null
}

export function montarPublico(contatos: Contato[], f: Filtro, agora: number) {
  const recebem: number[] = []
  const fora: { id: number; motivo: Motivo }[] = []
  for (const c of contatos) {
    if (!noFiltro(c, f, agora)) continue
    const motivo = impedimento(c, agora)
    if (motivo) fora.push({ id: c.id, motivo })
    else recebem.push(c.id)
  }
  return { recebem, fora }
}

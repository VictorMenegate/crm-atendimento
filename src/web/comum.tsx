import type { CSSProperties } from 'react'
import { CANAIS, type CanalId } from '../core/canais.ts'
import { useSessao } from './contexto.tsx'

export function Avatar({ nome }: { nome: string }) {
  const partes = nome.split(' ')
  const soma = [...nome].reduce((s, l) => s + l.charCodeAt(0), 0)
  return <span className="avatar" aria-hidden="true" style={{ '--h': (soma * 137) % 360 } as CSSProperties}>{(partes[0]?.[0] ?? '') + (partes.length > 1 ? partes.at(-1)![0] : '')}</span>
}
const TRACOS: Record<CanalId, string> = {
  chat: 'M3 3.5h10v7H7.5L4.5 13v-2.5H3z', email: 'M2.5 4h11v8h-11zM2.5 4.5 8 9l5.5-4.5', mercadao: 'M3.5 6h9l-.7 7H4.2zM5.8 6V5a2.2 2.2 0 0 1 4.4 0v1',
}
export const IconeCanal = ({ canal }: { canal: CanalId }) => (
  <svg className={`canal canal-${canal}`} viewBox="0 0 16 16" role="img" aria-label={CANAIS[canal].nome}><title>{CANAIS[canal].nome}</title><path d={TRACOS[canal]} /></svg>
)
export function Etiqueta({ id, aoTirar }: { id: number; aoTirar?: () => void }) {
  const e = useSessao().base.etiquetas.find((x) => x.id === id)
  if (!e) return null
  return <span className="etiqueta" style={{ '--c': e.cor } as CSSProperties}>{e.nome}{aoTirar && <button type="button" aria-label={`Tirar ${e.nome}`} onClick={aoTirar}>×</button>}</span>
}

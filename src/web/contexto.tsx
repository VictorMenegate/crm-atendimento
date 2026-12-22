import { createContext, use, useEffect } from 'react'
import type { Prioridade, Situacao, Status } from '../core/sla.ts'
import type { Base } from '../server/rotas/ajustes.ts'
import type { Tom } from './kit/ui.tsx'

export interface Sessao {
  base: Base; recarregarBase: () => Promise<void>
  /** Quem está usando a tela. Não há login. */
  eu: number; setEu: (id: number) => void
  /** Muda a cada batida do relógio; as telas vivas se atualizam com ele. */
  pulso: number
}
export const Contexto = createContext<Sessao | null>(null)
export const useSessao = () => use(Contexto)!
export function useAoPulsar(fn: () => unknown) {
  const { pulso } = useSessao()
  useEffect(() => { if (pulso) void fn() }, [pulso])
}

export const TOM_SLA: Record<Situacao, Tom> = { no_prazo: 'bom', risco: 'aviso', estourado: 'ruim' }
export const NOME_PRIORIDADE: Record<Prioridade, string> = { urgente: 'Urgente', alta: 'Alta', normal: 'Normal', baixa: 'Baixa' }
export const NOME_STATUS: Record<Status, string> = { aberta: 'Aberta', aguardando: 'Aguardando', resolvida: 'Resolvida' }

/** Duração em tempo útil: "8 min", "3 h 20". */
export function duracao(ms: number): string {
  const min = Math.round(Math.abs(ms) / 60_000)
  if (min < 60) return `${min} min`
  const resto = min % 60
  return `${Math.floor(min / 60)} h${resto ? ` ${String(resto).padStart(2, '0')}` : ''}`
}
const hora = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' })
const diaMes = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' })
const porExtenso = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })
export const aHora = (t: number) => hora.format(t)
export const oDia = (t: number) => diaMes.format(t)
const distancia = (t: number) => Math.round((new Date(t).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000)
export function diaRelativo(t: number, extenso = false): string {
  const d = distancia(t)
  return d === 0 ? 'hoje' : d === 1 ? 'amanhã' : d === -1 ? 'ontem' : extenso ? porExtenso.format(t) : oDia(t)
}
/** Hora se for hoje; senão, o dia. */
export const quando = (t: number) => (distancia(t) === 0 ? aHora(t) : diaRelativo(t))
export const momento = (t: number) => (distancia(t) === 0 ? aHora(t) : `${diaRelativo(t)}, ${aHora(t)}`)

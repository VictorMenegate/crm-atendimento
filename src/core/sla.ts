import { MIN, somarUteis, uteisEntre, type Expediente } from './expediente.ts'

export type Status = 'aberta' | 'aguardando' | 'resolvida'
export type Prioridade = 'baixa' | 'normal' | 'alta' | 'urgente'
export const PRIORIDADES: Prioridade[] = ['urgente', 'alta', 'normal', 'baixa']

/** O que mexe no relógio. Mensagem de robô e nota interna não são marcos. */
export interface Marco { em: number; tipo: 'cliente' | 'equipe' | Status; pessoaId?: number | null }
export interface Meta { respostaMin: number; resolucaoMin: number }
export type Metas = Record<Prioridade, Meta>
export type Situacao = 'no_prazo' | 'risco' | 'estourado'

export interface Relogio {
  consumido: number
  meta: number
  /** Negativo quando passou. */
  resta: number
  situacao: Situacao
  /** Quando vence, se o relógio continuar correndo. Null se parado ou já estourado. */
  venceEm: number | null
}
export interface Resposta { pessoaId: number | null; desde: number; em: number; util: number }
export interface Trecho { tipo: 'correndo' | 'pausado'; util: number }
export interface Sla {
  status: Status
  /** Null quando não há cliente esperando resposta. */
  resposta: Relogio | null
  resolucao: Relogio
  respostas: Resposta[]
  /** Tempo útil em ordem, já sem noites, feriados e o período resolvido. */
  trechos: Trecho[]
}

export const FRACAO_RISCO = 0.75

function relogio(consumido: number, metaMin: number, correndo: boolean, e: Expediente, agora: number): Relogio {
  const meta = metaMin * MIN
  const resta = meta - consumido
  const situacao = resta < 0 ? 'estourado' : consumido >= meta * FRACAO_RISCO ? 'risco' : 'no_prazo'
  return { consumido, meta, resta, situacao, venceEm: correndo && resta >= 0 ? somarUteis(e, agora, resta) : null }
}

/**
 * Refaz os dois relógios a partir da linha do tempo:
 * - resposta: da primeira mensagem sem retorno até alguém da equipe responder;
 * - resolução: todo o tempo útil em que a conversa esteve aberta.
 * Aguardar o cliente pausa ambos; resolver encerra a espera por resposta.
 */
export function calcularSla(marcos: Marco[], meta: Meta, e: Expediente, agora: number): Sla {
  const linha = marcos.filter((m) => m.em <= agora).sort((a, b) => a.em - b.em)
  let status: Status = 'aberta'
  let desde: number | null = null
  let espera = 0
  let total = 0
  let antes = linha[0]?.em ?? agora
  const respostas: Resposta[] = []
  const trechos: Trecho[] = []

  const andar = (ate: number) => {
    const util = status === 'resolvida' ? 0 : uteisEntre(e, antes, ate)
    antes = ate
    if (!util) return
    const tipo = status === 'aberta' ? 'correndo' : 'pausado'
    if (tipo === 'correndo') {
      total += util
      if (desde !== null) espera += util
    }
    const ultimo = trechos.at(-1)
    if (ultimo?.tipo === tipo) ultimo.util += util
    else trechos.push({ tipo, util })
  }

  for (const m of linha) {
    andar(m.em)
    if (m.tipo === 'cliente') {
      status = 'aberta'
      desde ??= m.em
    } else if (m.tipo === 'equipe') {
      if (desde !== null) respostas.push({ pessoaId: m.pessoaId ?? null, desde, em: m.em, util: espera })
      desde = null
      espera = 0
    } else {
      status = m.tipo
      if (m.tipo === 'resolvida') { desde = null; espera = 0 }
    }
  }
  andar(agora)
  const correndo = status === 'aberta'
  return {
    status,
    resposta: desde === null ? null : relogio(espera, meta.respostaMin, correndo, e, agora),
    resolucao: relogio(total, meta.resolucaoMin, correndo, e, agora),
    respostas,
    trechos,
  }
}

/** Ordem da caixa: quem espera resposta primeiro, pelo que falta; depois as abertas; por fim as pausadas. */
export function compararUrgencia(a: Sla, b: Sla): number {
  const grupo = (s: Sla) => (s.resposta && s.status === 'aberta' ? 0 : s.status === 'aberta' ? 1 : s.status === 'aguardando' ? 2 : 3)
  return grupo(a) - grupo(b) || (a.resposta ?? a.resolucao).resta - (b.resposta ?? b.resolucao).resta
}

export interface Pedaco { tipo: 'correndo' | 'pausado' | 'excedido' | 'restante'; util: number }
/** A resolução como fita: o que já correu, as pausas no lugar em que ocorreram e o que resta até a meta. */
export function fita(s: Sla): Pedaco[] {
  const saida: Pedaco[] = []
  let livre = s.resolucao.meta
  for (const t of s.trechos) {
    if (t.tipo === 'pausado') { saida.push(t); continue }
    const dentro = Math.min(livre, t.util)
    livre -= dentro
    if (dentro) saida.push({ tipo: 'correndo', util: dentro })
    if (t.util > dentro) saida.push({ tipo: 'excedido', util: t.util - dentro })
  }
  if (livre && s.status !== 'resolvida') saida.push({ tipo: 'restante', util: livre })
  return saida
}

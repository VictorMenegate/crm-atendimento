import type { CanalId } from './canais.ts'
import type { Prioridade, Status } from './sla.ts'
import { contemTermo } from './texto.ts'

export type TipoGatilho = 'conversa_criada' | 'mensagem_cliente' | 'etiqueta_adicionada' | 'prioridade_mudou' | 'status_mudou' | 'sla_em_risco'
/** `valor` vazio aceita qualquer um. Etiqueta, fila e pessoa viajam como id em texto. */
export interface Gatilho { tipo: TipoGatilho; valor?: string }
export interface Condicao { campo: 'canal' | 'prioridade' | 'etiqueta' | 'texto' | 'expediente' | 'dono'; op: 'e' | 'nao_e'; valor: string }
export interface Acao { tipo: 'etiquetar' | 'desetiquetar' | 'prioridade' | 'fila' | 'atribuir' | 'responder' | 'nota' | 'status'; valor: string }
export interface Regra { id: number; nome: string; ativa: boolean; gatilho: Gatilho; condicoes: Condicao[]; acoes: Acao[] }

export interface Situacao {
  canal: CanalId
  prioridade: Prioridade
  status: Status
  etiquetas: number[]
  filaId: number | null
  pessoaId: number | null
  /** Última mensagem do cliente. */
  texto: string
  aberto: boolean
}
export interface Efeito { regraId: number; acao: Acao }
export interface Passo { regraId: number; resultado: 'rodou' | 'sem_efeito' | 'condicao' | 'laco' }
export interface Contexto {
  agora: number
  /** Quando cada regra respondeu a esta conversa pela última vez. */
  respondeuEm: Record<number, number>
}
/** A mesma regra não responde de novo à mesma conversa antes disso: dois robôs conversando param aqui. */
export const DESCANSO_RESPOSTA = 4 * 3_600_000

function vale(c: Condicao, s: Situacao): boolean {
  const sim = {
    canal: () => s.canal === c.valor,
    prioridade: () => s.prioridade === c.valor,
    etiqueta: () => s.etiquetas.includes(Number(c.valor)),
    texto: () => contemTermo(s.texto, c.valor),
    expediente: () => s.aberto === (c.valor === 'aberto'),
    dono: () => (s.pessoaId !== null) === (c.valor === 'com'),
  }[c.campo]()
  return c.op === 'e' ? sim : !sim
}
const casa = (g: Gatilho, e: Gatilho) => g.tipo === e.tipo && (!g.valor || g.valor === e.valor)

/** Aplica no estado. Devolve null se nada mudaria; senão, os eventos que a mudança provoca. */
function aplicar(a: Acao, s: Situacao, regraId: number, ctx: Contexto): Gatilho[] | null {
  const id = Number(a.valor)
  switch (a.tipo) {
    case 'etiquetar':
      if (s.etiquetas.includes(id)) return null
      s.etiquetas = [...s.etiquetas, id]
      return [{ tipo: 'etiqueta_adicionada', valor: a.valor }]
    case 'desetiquetar':
      if (!s.etiquetas.includes(id)) return null
      s.etiquetas = s.etiquetas.filter((x) => x !== id)
      return []
    case 'prioridade':
      if (s.prioridade === a.valor) return null
      s.prioridade = a.valor as Prioridade
      return [{ tipo: 'prioridade_mudou', valor: a.valor }]
    case 'status':
      if (s.status === a.valor) return null
      s.status = a.valor as Status
      return [{ tipo: 'status_mudou', valor: a.valor }]
    case 'fila':
      if (s.filaId === id) return null
      s.filaId = id
      s.pessoaId = null
      return []
    case 'atribuir':
      if (s.pessoaId === id) return null
      s.pessoaId = id
      return []
    case 'responder':
      if (ctx.agora - (ctx.respondeuEm[regraId] ?? -Infinity) < DESCANSO_RESPOSTA) return null
      return []
    case 'nota':
      return []
  }
}

/**
 * Processa o evento e tudo o que ele desencadeia, em largura.
 * Cada regra roda no máximo uma vez por cascata, então o número de rodadas é limitado pelo de regras.
 */
export function executar(regras: Regra[], inicial: Situacao, evento: Gatilho, ctx: Contexto) {
  const situacao = { ...inicial }
  const efeitos: Efeito[] = []
  const passos: Passo[] = []
  const usadas = new Set<number>()
  const fila: Gatilho[] = [evento]
  for (let e = fila.shift(); e; e = fila.shift()) {
    for (const r of regras) {
      if (!r.ativa || !casa(r.gatilho, e)) continue
      if (!r.condicoes.every((c) => vale(c, situacao))) { passos.push({ regraId: r.id, resultado: 'condicao' }); continue }
      if (usadas.has(r.id)) { passos.push({ regraId: r.id, resultado: 'laco' }); continue }
      usadas.add(r.id)
      let mudou = false
      for (const acao of r.acoes) {
        const novos = aplicar(acao, situacao, r.id, ctx)
        if (!novos) continue
        mudou = true
        efeitos.push({ regraId: r.id, acao })
        fila.push(...novos)
      }
      passos.push({ regraId: r.id, resultado: mudou ? 'rodou' : 'sem_efeito' })
    }
  }
  return { situacao, efeitos, passos }
}

const provoca = (a: Acao): Gatilho | null =>
  a.tipo === 'etiquetar' ? { tipo: 'etiqueta_adicionada', valor: a.valor }
  : a.tipo === 'prioridade' ? { tipo: 'prioridade_mudou', valor: a.valor }
  : a.tipo === 'status' ? { tipo: 'status_mudou', valor: a.valor }
  : null

/** Grupos de regras ativas que se acionam em círculo (componentes fortemente conexos). Ignora as condições. */
export function lacos(regras: Regra[]): number[][] {
  const ativas = regras.filter((r) => r.ativa)
  const alcanca = new Map(ativas.map((r) => {
    const vistos = new Set<number>()
    const pilha = [r]
    for (let atual = pilha.pop(); atual; atual = pilha.pop()) {
      for (const a of atual.acoes) {
        const e = provoca(a)
        if (e) for (const p of ativas) if (casa(p.gatilho, e) && !vistos.has(p.id)) { vistos.add(p.id); pilha.push(p) }
      }
    }
    return [r.id, vistos] as const
  }))
  const grupos: number[][] = []
  const feitos = new Set<number>()
  for (const { id } of ativas) {
    if (feitos.has(id) || !alcanca.get(id)!.has(id)) continue
    const grupo = ativas.map((r) => r.id).filter((o) => alcanca.get(id)!.has(o) && alcanca.get(o)!.has(id))
    grupo.forEach((g) => feitos.add(g))
    grupos.push(grupo)
  }
  return grupos
}

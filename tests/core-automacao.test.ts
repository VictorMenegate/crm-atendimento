import { describe, expect, test } from 'vitest'
import { DESCANSO_RESPOSTA, executar, lacos, type Acao, type Gatilho, type Regra, type Situacao } from '../src/core/automacao.ts'

const base: Situacao = { canal: 'chat', prioridade: 'normal', status: 'aberta', etiquetas: [], filaId: 1, pessoaId: null, texto: 'Quero cancelar o pedido', aberto: true }
const regra = (id: number, gatilho: Gatilho, acoes: Acao[], resto: Partial<Regra> = {}): Regra => ({ id, nome: `R${id}`, ativa: true, gatilho, condicoes: [], acoes, ...resto })
const ctx = { agora: 1e12, respondeuEm: {} }
const chegou: Gatilho = { tipo: 'mensagem_cliente' }
const rodar = (rs: Regra[], s: Partial<Situacao> = {}, e = chegou, c = ctx) => executar(rs, { ...base, ...s }, e, c)

describe('execução', () => {
  test('uma regra vê o que a anterior mudou e a cascata segue', () => {
    const r = rodar([
      regra(1, chegou, [{ tipo: 'etiquetar', valor: '5' }], { condicoes: [{ campo: 'texto', op: 'e', valor: 'cancel*' }] }),
      regra(2, { tipo: 'etiqueta_adicionada', valor: '5' }, [{ tipo: 'prioridade', valor: 'alta' }]),
      regra(3, { tipo: 'prioridade_mudou', valor: 'alta' }, [{ tipo: 'fila', valor: '2' }], { condicoes: [{ campo: 'etiqueta', op: 'e', valor: '5' }] }),
    ])
    expect(r.situacao).toMatchObject({ etiquetas: [5], prioridade: 'alta', filaId: 2 })
    expect(r.passos.map((p) => p.resultado)).toEqual(['rodou', 'rodou', 'rodou'])
  })
  test('laço de duas regras para sozinho e fica no rastro', () => {
    const r = rodar([
      regra(1, { tipo: 'prioridade_mudou' }, [{ tipo: 'prioridade', valor: 'alta' }]),
      regra(2, { tipo: 'prioridade_mudou' }, [{ tipo: 'prioridade', valor: 'baixa' }]),
    ], {}, { tipo: 'prioridade_mudou', valor: 'normal' })
    expect(r.efeitos).toHaveLength(2)
    expect(r.passos.filter((p) => p.resultado === 'laco')).toHaveLength(4)
  })
  test('ação que não muda nada não gera evento', () => {
    const r = rodar([
      regra(1, chegou, [{ tipo: 'etiquetar', valor: '5' }]),
      regra(2, { tipo: 'etiqueta_adicionada' }, [{ tipo: 'prioridade', valor: 'urgente' }]),
    ], { etiquetas: [5] })
    expect(r.efeitos).toEqual([])
    expect(r.passos).toEqual([{ regraId: 1, resultado: 'sem_efeito' }])
  })
  test('desligada não roda, e valor do gatilho filtra', () => {
    expect(rodar([regra(1, chegou, [{ tipo: 'nota', valor: 'x' }], { ativa: false })]).passos).toEqual([])
    expect(rodar([regra(1, { tipo: 'etiqueta_adicionada', valor: '9' }, [{ tipo: 'nota', valor: 'x' }])], {}, { tipo: 'etiqueta_adicionada', valor: '5' }).passos).toEqual([])
  })
  test('resposta automática descansa entre uma e outra', () => {
    const rs = [regra(1, chegou, [{ tipo: 'responder', valor: 'Oi' }])]
    const em = (atras: number) => rodar(rs, {}, chegou, { ...ctx, respondeuEm: { 1: ctx.agora - atras } }).efeitos.length
    expect(em(DESCANSO_RESPOSTA - 1)).toBe(0)
    expect(em(DESCANSO_RESPOSTA)).toBe(1)
  })
  test('mudar de fila solta o dono', () => {
    expect(rodar([regra(1, chegou, [{ tipo: 'fila', valor: '2' }])], { pessoaId: 3 }).situacao).toMatchObject({ filaId: 2, pessoaId: null })
  })
  test('cada campo de condição, afirmado e negado', () => {
    const passa = (campo: string, valor: string, op = 'e') => rodar([regra(1, chegou, [{ tipo: 'nota', valor: 'x' }], { condicoes: [{ campo, op, valor } as never] })]).efeitos.length === 1
    for (const [campo, sim, nao] of [['canal', 'chat', 'email'], ['prioridade', 'normal', 'alta'], ['texto', 'pedido', 'troca'], ['expediente', 'aberto', 'fechado'], ['dono', 'sem', 'com']] as const) {
      expect([campo, passa(campo, sim), passa(campo, nao), passa(campo, nao, 'nao_e')]).toEqual([campo, true, false, true])
    }
  })
  test('não altera a situação recebida', () => {
    const s = { ...base, etiquetas: [1] }
    executar([regra(1, chegou, [{ tipo: 'etiquetar', valor: '2' }])], s, chegou, ctx)
    expect(s.etiquetas).toEqual([1])
  })
})

describe('laços possíveis', () => {
  const etiquetaDaPrioridade = regra(1, { tipo: 'prioridade_mudou', valor: 'urgente' }, [{ tipo: 'etiquetar', valor: '5' }])
  const prioridadeDaEtiqueta = regra(2, { tipo: 'etiqueta_adicionada', valor: '5' }, [{ tipo: 'prioridade', valor: 'urgente' }])
  test('acha o círculo e ignora quem só o alimenta', () => {
    const entrada = regra(3, chegou, [{ tipo: 'etiquetar', valor: '5' }])
    expect(lacos([entrada, etiquetaDaPrioridade, prioridadeDaEtiqueta])).toEqual([[1, 2]])
  })
  test('valor diferente ou regra desligada quebra o círculo', () => {
    expect(lacos([etiquetaDaPrioridade, { ...prioridadeDaEtiqueta, gatilho: { tipo: 'etiqueta_adicionada', valor: '6' } }])).toEqual([])
    expect(lacos([etiquetaDaPrioridade, { ...prioridadeDaEtiqueta, ativa: false }])).toEqual([])
  })
  test('regra que aciona a si mesma', () => {
    expect(lacos([regra(9, { tipo: 'prioridade_mudou' }, [{ tipo: 'prioridade', valor: 'alta' }])])).toEqual([[9]])
  })
})

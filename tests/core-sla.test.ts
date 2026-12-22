import { describe, expect, test } from 'vitest'
import { aberto, MIN, problemaNoExpediente, proximaAbertura, somarUteis, subtrairUteis, uteisEntre, type Expediente } from '../src/core/expediente.ts'
import { calcularSla, compararUrgencia, fita, type Marco } from '../src/core/sla.ts'

const util = [{ de: 540, ate: 1080 }]
/** Seg a sex das 9h às 18h, sábado das 9h às 12h, em São Paulo. */
const exp: Expediente = { fusoMin: -180, semana: [[], util, util, util, util, util, [{ de: 540, ate: 720 }]], feriados: ['2026-06-04'] }
const t = (s: string) => Date.parse(`${s}:00-03:00`)
// 1º de junho de 2026 é segunda-feira.
const H = 60 * MIN

describe('expediente', () => {
  test('conta só o que está aberto', () => {
    expect(uteisEntre(exp, t('2026-06-01T10:00'), t('2026-06-01T11:30'))).toBe(90 * MIN)
    expect(uteisEntre(exp, t('2026-06-01T17:00'), t('2026-06-02T10:00'))).toBe(2 * H)
    expect(uteisEntre(exp, t('2026-06-01T20:00'), t('2026-06-02T08:00'))).toBe(0)
  })
  test('atravessa fim de semana e feriado', () => {
    expect(uteisEntre(exp, t('2026-06-05T17:00'), t('2026-06-08T10:00'))).toBe(1 * H + 3 * H + 1 * H)
    expect(uteisEntre(exp, t('2026-06-03T17:00'), t('2026-06-05T10:00'))).toBe(2 * H)
  })
  test('o dia é o local, não o do UTC', () => {
    // 21h30 de sexta em São Paulo já é sábado em UTC.
    expect(proximaAbertura(exp, t('2026-06-05T21:30'))).toBe(t('2026-06-06T09:00'))
    expect(proximaAbertura(exp, t('2026-06-06T13:00'))).toBe(t('2026-06-08T09:00'))
  })
  test('intervalo de almoço fecha no meio do dia', () => {
    const almoco = { ...exp, semana: exp.semana.map((d) => (d.length ? [{ de: 540, ate: 720 }, { de: 780, ate: 1080 }] : [])) }
    expect(uteisEntre(almoco, t('2026-06-01T11:00'), t('2026-06-01T14:00'))).toBe(2 * H)
    expect(aberto(almoco, t('2026-06-01T12:30'))).toBe(false)
    expect(somarUteis(almoco, t('2026-06-01T11:30'), H)).toBe(t('2026-06-01T13:30'))
  })
  test('prazo que termina no fechamento vence hoje, não na abertura seguinte', () => {
    expect(somarUteis(exp, t('2026-06-01T17:00'), H)).toBe(t('2026-06-01T18:00'))
    expect(somarUteis(exp, t('2026-06-01T17:00'), H + MIN)).toBe(t('2026-06-02T09:01'))
  })
  test('somar e subtrair concordam com a contagem', () => {
    for (let i = 1; i < 400; i++) {
      const inicio = t('2026-06-01T00:00') + i * 37 * MIN
      const ms = (i * 53 * MIN) % (40 * H) + MIN
      expect(uteisEntre(exp, inicio, somarUteis(exp, inicio, ms)!)).toBe(ms)
      expect(uteisEntre(exp, subtrairUteis(exp, inicio, ms)!, inicio)).toBe(ms)
    }
  })
  test('calendário sempre fechado não trava', () => {
    const nunca = { ...exp, semana: exp.semana.map(() => []) }
    expect(somarUteis(nunca, 0, H)).toBeNull()
    expect(proximaAbertura(nunca, 0)).toBeNull()
    expect(problemaNoExpediente(nunca)).toMatch(/ao menos um dia/)
  })
  test('recusa faixa invertida ou sobreposta', () => {
    const com = (d: { de: number; ate: number }[]) => problemaNoExpediente({ ...exp, semana: [d, [], [], [], [], [], []] })
    expect(com([{ de: 600, ate: 600 }])).toMatch(/fim da faixa/)
    expect(com([{ de: 540, ate: 720 }, { de: 700, ate: 800 }])).toMatch(/sobrepor/)
    expect(com([{ de: 540, ate: 720 }, { de: 720, ate: 800 }])).toBeNull()
  })
})

describe('SLA', () => {
  const meta = { respostaMin: 60, resolucaoMin: 240 }
  const m = (tipo: Marco['tipo'], quando: string, pessoaId?: number): Marco => ({ tipo, em: t(quando), pessoaId })
  const calc = (marcos: Marco[], agora: string) => calcularSla(marcos, meta, exp, t(agora))

  test('a espera conta da primeira mensagem sem retorno', () => {
    const s = calc([m('cliente', '2026-06-01T10:00'), m('cliente', '2026-06-01T10:20')], '2026-06-01T10:30')
    expect(s.resposta).toMatchObject({ consumido: 30 * MIN, situacao: 'no_prazo', venceEm: t('2026-06-01T11:00') })
  })
  test('mensagem à noite só começa a contar na abertura', () => {
    const s = calc([m('cliente', '2026-06-01T22:00')], '2026-06-02T09:50')
    expect(s.resposta).toMatchObject({ consumido: 50 * MIN, situacao: 'risco', venceEm: t('2026-06-02T10:00') })
  })
  test('no limite exato ainda está no prazo; um minuto depois, estourou', () => {
    expect(calc([m('cliente', '2026-06-01T10:00')], '2026-06-01T11:00').resposta).toMatchObject({ resta: 0, situacao: 'risco' })
    expect(calc([m('cliente', '2026-06-01T10:00')], '2026-06-01T11:01').resposta).toMatchObject({ resta: -MIN, situacao: 'estourado', venceEm: null })
  })
  test('aguardar o cliente pausa a resolução; a volta dele retoma', () => {
    const marcos = [m('cliente', '2026-06-01T10:00'), m('equipe', '2026-06-01T10:30', 7), m('aguardando', '2026-06-01T10:30'), m('cliente', '2026-06-01T15:00')]
    const parada = calc(marcos.slice(0, 3), '2026-06-01T14:00')
    expect(parada).toMatchObject({ status: 'aguardando', resposta: null, resolucao: { consumido: 30 * MIN, venceEm: null } })
    const volta = calc(marcos, '2026-06-01T15:15')
    expect(volta).toMatchObject({ status: 'aberta', resolucao: { consumido: 45 * MIN }, resposta: { consumido: 15 * MIN } })
    expect(volta.trechos).toEqual([
      { tipo: 'correndo', util: 30 * MIN }, { tipo: 'pausado', util: 270 * MIN }, { tipo: 'correndo', util: 15 * MIN },
    ])
  })
  test('cada resposta fica com quem respondeu, e só a primeira conta', () => {
    const s = calc([
      m('cliente', '2026-06-01T10:00'), m('equipe', '2026-06-01T10:10', 1), m('equipe', '2026-06-01T10:40', 2),
      m('cliente', '2026-06-01T17:50'), m('equipe', '2026-06-02T09:05', 2),
    ], '2026-06-02T10:00')
    expect(s.respostas.map((r) => [r.pessoaId, r.util / MIN])).toEqual([[1, 10], [2, 15]])
  })
  test('resolver encerra a espera, e o tempo resolvido não conta na reabertura', () => {
    const s = calc([m('cliente', '2026-06-01T10:00'), m('resolvida', '2026-06-01T11:00'), m('cliente', '2026-06-03T09:00')], '2026-06-03T10:00')
    expect(s.resolucao.consumido).toBe(2 * H)
    expect(s.respostas).toEqual([])
    expect(s.resposta?.consumido).toBe(H)
  })
  test('ignora marco no futuro e aceita fora de ordem', () => {
    const s = calc([m('equipe', '2026-06-01T10:10', 1), m('cliente', '2026-06-01T10:00'), m('resolvida', '2026-06-09T10:00')], '2026-06-01T11:00')
    expect(s.status).toBe('aberta')
    expect(s.respostas).toHaveLength(1)
  })
  test('a fita mantém pausas no lugar e marca o excedido', () => {
    const s = calc([m('cliente', '2026-06-01T09:00'), m('equipe', '2026-06-01T11:00', 1), m('aguardando', '2026-06-01T11:00'), m('cliente', '2026-06-01T12:00')], '2026-06-01T15:00')
    expect(fita(s).map((p) => [p.tipo, p.util / H])).toEqual([['correndo', 2], ['pausado', 1], ['correndo', 2], ['excedido', 1]])
    const cedo = calc([m('cliente', '2026-06-01T09:00')], '2026-06-01T10:00')
    expect(fita(cedo).map((p) => [p.tipo, p.util / H])).toEqual([['correndo', 1], ['restante', 3]])
  })
  test('ordena por espera, depois abertas, depois pausadas', () => {
    const agora = '2026-06-01T12:00'
    const pausada = calc([m('cliente', '2026-06-01T09:00'), m('equipe', '2026-06-01T09:10', 1), m('aguardando', '2026-06-01T09:10')], agora)
    const respondida = calc([m('cliente', '2026-06-01T09:00'), m('equipe', '2026-06-01T09:10', 1)], agora)
    const nova = calc([m('cliente', '2026-06-01T11:50')], agora)
    const estourada = calc([m('cliente', '2026-06-01T10:00')], agora)
    expect([pausada, respondida, nova, estourada].sort(compararUrgencia)).toEqual([estourada, nova, respondida, pausada])
  })
})

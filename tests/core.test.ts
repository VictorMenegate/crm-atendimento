import { describe, expect, test } from 'vitest'
import { CANAIS, vetoDoCanal } from '../src/core/canais.ts'
import { falaDoCliente, FALAS_POR_CONVERSA } from '../src/core/cliente-simulado.ts'
import { escolher, type Atendente } from '../src/core/distribuicao.ts'
import { mediana, percentil } from '../src/core/estatistica.ts'
import { encaixar, parado, resumir } from '../src/core/funil.ts'
import { montarPublico, type Contato } from '../src/core/segmento.ts'
import { contemTermo, pediuParaSair, preencher, saudacao } from '../src/core/texto.ts'

describe('texto', () => {
  test('termo é palavra inteira, sem acento; asterisco casa pelo começo', () => {
    expect(contemTermo('Tenho uma solicitação', 'sol')).toBe(false)
    expect(contemTermo('Tenho uma solicitação', 'solicitacao')).toBe(true)
    expect(contemTermo('Quero trocar!', 'devol*, troc*')).toBe(true)
    expect(contemTermo('Cadê a nota fiscal?', 'nota fiscal')).toBe(true)
    expect(contemTermo('qualquer coisa', ' , *')).toBe(false)
  })
  test.each(['SAIR', 'sair.', 'Por favor, parar', 'Não quero mais receber', 'cancelar inscrição'])('%s é saída', (t) => expect(pediuParaSair(t)).toBe(true))
  test.each(['quero parar de regar', 'sair do vaso', 'cancelar pedido', ''])('%s não é saída', (t) => expect(pediuParaSair(t)).toBe(false))
  test('preenche, usa reserva e lista o que falta', () => {
    expect(preencher('Oi, {{ cliente }}! {{pedido|seu pedido}} e {{prazo}}', { cliente: 'Lia', pedido: null }))
      .toEqual({ texto: 'Oi, Lia! seu pedido e {{prazo}}', faltam: ['prazo'] })
  })
  test('valor com chaves não expande de novo, e propriedade herdada não vaza', () => {
    expect(preencher('{{a}}', { a: '{{b}}', b: 'x' })).toEqual({ texto: '{{b}}', faltam: [] })
    expect(preencher('{{constructor}}', {}).faltam).toEqual(['constructor'])
  })
  test('saudação', () => expect([4, 5, 12, 18].map(saudacao)).toEqual(['Boa noite', 'Bom dia', 'Boa tarde', 'Boa noite']))
})

describe('canais', () => {
  test('marketplace veta contato, mas não pedido, CEP nem valor', () => {
    for (const t of ['me chama no (11) 90000-0001', 'ligue 11 90000-0001', '11900000001', 'lia@example.com', 'veja https://example.com/x']) expect(vetoDoCanal(CANAIS.mercadao, t)).toMatch(/não aceita/)
    for (const t of ['Pedido VS-10423', 'CEP 01000-000', 'Fica R$ 1.249,90 em 10 a 12 dias', 'Pedido 2026000123456']) expect(vetoDoCanal(CANAIS.mercadao, t)).toBeNull()
    expect(vetoDoCanal(CANAIS.chat, 'lia@example.com')).toBeNull()
  })
  test('limite e vazio', () => {
    expect(vetoDoCanal(CANAIS.mercadao, 'a'.repeat(350))).toBeNull()
    expect(vetoDoCanal(CANAIS.mercadao, 'a'.repeat(351))).toMatch(/350/)
    expect(vetoDoCanal(CANAIS.chat, '  ')).toMatch(/Escreva/)
  })
})

describe('distribuição', () => {
  const a = (id: number, x: Partial<Atendente> = {}): Atendente => ({ id, disponivel: true, capacidade: 4, carga: 0, ultimaEm: null, ...x })
  test('ocupação é proporcional à capacidade', () => expect(escolher([a(1, { carga: 2 }), a(2, { carga: 3, capacidade: 10 })])).toBe(2))
  test('empate vai para quem recebeu há mais tempo', () => expect(escolher([a(1, { ultimaEm: 20 }), a(2, { ultimaEm: 10 })])).toBe(2))
  test('ausente, lotado e quem transferiu ficam de fora', () => {
    expect(escolher([a(1, { disponivel: false }), a(2, { carga: 4 }), a(3)], 3)).toBeNull()
    expect(escolher([a(1, { capacidade: 0 })])).toBeNull()
  })
})

describe('percentil', () => {
  test('devolve valor observado', () => {
    expect(percentil([], 90)).toBeNull()
    expect(percentil([7], 90)).toBe(7)
    expect(percentil([10, 1, 9, 2, 8, 3, 7, 4, 6, 5], 90)).toBe(9)
    expect(mediana([4, 1, 3, 2])).toBe(2)
    expect(percentil([1, 2, 3], 0)).toBe(1)
  })
  test('não ordena o vetor recebido', () => { const v = [3, 1]; mediana(v); expect(v).toEqual([3, 1]) })
})

describe('público da campanha', () => {
  const DIA = 86_400_000
  const agora = 1000 * DIA
  const c = (id: number, x: Partial<Contato> = {}): Contato => ({ id, email: 'a@example.com', uf: 'SP', saiuEm: null, conversaAberta: false, ultimaCampanhaEm: null, compras: [{ em: agora - 40 * DIA, total: 9000, canal: 'chat', categoria: 'Vasos' }], ...x })
  test('quem saiu fica fora com esse motivo, mesmo tendo outros', () => {
    const r = montarPublico([c(1), c(2, { saiuEm: 1, email: null, conversaAberta: true }), c(3, { email: null }), c(4, { conversaAberta: true }), c(5, { ultimaCampanhaEm: agora - 6 * DIA }), c(6, { ultimaCampanhaEm: agora - 7 * DIA })], {}, agora)
    expect(r.recebem).toEqual([1, 6])
    expect(r.fora.map((f) => f.motivo)).toEqual(['saiu', 'sem_email', 'em_atendimento', 'recente'])
  })
  test('fora do filtro não conta como excluído', () => {
    expect(montarPublico([c(1, { uf: 'MG', saiuEm: 1 })], { uf: 'SP' }, agora)).toEqual({ recebem: [], fora: [] })
  })
  test('canal e categoria valem para a mesma compra', () => {
    const misto = c(1, { compras: [{ em: 1, total: 1, canal: 'chat', categoria: 'Vasos' }, { em: 1, total: 1, canal: 'email', categoria: 'Mudas' }] })
    expect(montarPublico([misto], { canal: 'chat', categoria: 'Mudas' }, agora).recebem).toEqual([])
    expect(montarPublico([misto], { canal: 'email', categoria: 'Mudas' }, agora).recebem).toEqual([1])
  })
  test('recência olha a última compra; sem compra não é inativo', () => {
    const f = { semComprarHa: 40 }
    expect(montarPublico([c(1), c(2, { compras: [] }), c(3, { compras: [{ em: agora - 39 * DIA, total: 1, canal: 'chat', categoria: 'x' }] })], f, agora).recebem).toEqual([1])
    expect(montarPublico([c(1)], { comprouEm: 39 }, agora).recebem).toEqual([])
    expect(montarPublico([c(1)], { gastoMin: 9001 }, agora).recebem).toEqual([])
  })
})

describe('funil', () => {
  const etapas = [{ id: 1, nome: 'Novo', chance: 10, paradoDias: 2 }, { id: 2, nome: 'Proposta', chance: 55, paradoDias: 5 }]
  test('encaixa em qualquer posição e segura índice fora da faixa', () => {
    expect(encaixar([1, 2, 3], 1, 1)).toEqual([2, 1, 3])
    expect(encaixar([1, 2], 9, 99)).toEqual([1, 2, 9])
    expect(encaixar([], 9, -1)).toEqual([9])
  })
  test('previsto pondera pela chance; conversão só sobre fechados', () => {
    const k = (id: number, etapaId: number, valor: number, status: 'aberto' | 'ganho' | 'perdido' = 'aberto') => ({ id, etapaId, valor, status, movidoEm: 0 })
    const r = resumir([k(1, 1, 1005), k(2, 2, 2000), k(3, 2, 500, 'ganho'), k(4, 1, 900, 'perdido')], etapas)
    expect(r).toMatchObject({ total: 3005, previsto: 101 + 1100, ganho: 500, conversao: 0.5 })
    expect(resumir([], etapas).conversao).toBeNull()
  })
  test('parado conta da última mudança de etapa', () => {
    const k = { id: 1, etapaId: 1, valor: 1, status: 'aberto' as const, movidoEm: 0 }
    expect([parado(k, etapas[0]!, 2 * 86_400_000), parado(k, etapas[0]!, 2 * 86_400_000 - 1), parado({ ...k, status: 'ganho' }, etapas[0]!, 1e12)]).toEqual([true, false, false])
  })
})

describe('cliente simulado', () => {
  const p = { conversaId: 3, vez: 1, resposta: 'Qual é o número do pedido?', ultimaFala: 'Oi', pedido: 'VS-1001' }
  test('responde ao assunto, sempre igual', () => {
    expect(falaDoCliente(p)?.texto).toContain('VS-1001')
    expect(falaDoCliente(p)).toEqual(falaDoCliente(p))
  })
  test('sem pedido não inventa número', () => expect(falaDoCliente({ ...p, pedido: null })?.texto).not.toMatch(/pedido|VS/))
  test('para no limite e depois da despedida', () => {
    expect(falaDoCliente({ ...p, vez: FALAS_POR_CONVERSA })).toBeNull()
    expect(falaDoCliente({ ...p, ultimaFala: 'Era só isso, valeu!' })).toBeNull()
  })
})

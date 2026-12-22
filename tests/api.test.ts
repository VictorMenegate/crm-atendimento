import { beforeEach, describe, expect, test } from 'vitest'
import { MIN } from '../src/core/expediente.ts'
import { createApp } from '../src/server/app.ts'
import { gravarConfig, lerConfig } from '../src/server/config.ts'
import type { Db } from '../src/server/db.ts'
import { abrirNode } from '../src/server/db-node.ts'
import type { Detalhe, ItemDaCaixa } from '../src/server/rotas/caixa.ts'
import { criarTabelas, semear } from '../src/server/schema.ts'

// Terça-feira, 10h em São Paulo.
const INICIO = Date.parse('2026-06-02T10:00:00-03:00')
let agora = INICIO
let db: Db
let app: ReturnType<typeof createApp>

beforeEach(() => {
  agora = INICIO
  db = abrirNode()
  criarTabelas(db)
  semear(db, agora)
  app = createApp(db, () => agora)
})
async function api<T = Record<string, unknown>>(url: string, metodo = 'GET', corpo?: unknown): Promise<{ s: number; d: T & { erro?: string; id: number } }> {
  const r = await app.request(`/api${url}`, { method: metodo, ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }) })
  return { s: r.status, d: (await r.json()) as never }
}
const post = <T = Record<string, unknown>>(url: string, corpo: unknown = {}) => api<T>(url, 'POST', corpo)
const ver = async (id: number) => (await api<Detalhe>(`/conversas/${id}`)).d
const caixa = async (q = '') => (await api<{ itens: ItemDaCaixa[]; contas: Record<string, number> }>(`/caixa?eu=1${q}`)).d
let seq = 0
const entrar = async (texto: string, x: Record<string, unknown> = {}) =>
  (await post<{ conversaId: number; duplicada: boolean }>('/entrada', { canal: 'chat', remetente: 'visitante-novo', nome: 'Zuleica Prates', texto, externoId: `m${++seq}`, ...x })).d
const enviar = (id: number, x: Record<string, unknown> = {}) => post(`/conversas/${id}/mensagens`, { por: 1, texto: 'Oi!', depois: 'aberta', vistoAte: 1e9, ...x })
const nomes = (d: Detalhe) => d.linhas.map((l) => l.tipo)

describe('caixa', () => {
  test('ordena por urgência e conta cada visão', async () => {
    const { itens, contas } = await caixa('&visao=minhas')
    expect(itens[0]!.cliente).toBe('Helena Vidal')
    expect(itens.every((i) => i.pessoaId === 1)).toBe(true)
    expect(contas.minhas).toBe(itens.length)
    expect((await caixa('&visao=fila')).itens).toHaveLength(contas.fila!)
  })
  test('busca no texto das mensagens e trata curinga como letra', async () => {
    expect((await caixa('&q=elevador')).itens.map((i) => i.cliente)).toEqual(['Otávio Brandão'])
    expect((await caixa('&q=%25')).itens).toEqual([])
    expect((await caixa('&canal=mercadao')).itens.every((i) => i.canal === 'mercadao')).toBe(true)
  })
  test('semente respeita as chaves e não entra duas vezes', () => {
    expect(db.all('PRAGMA foreign_key_check')).toEqual([])
    const n = db.get('SELECT COUNT(*) AS n FROM linha')
    semear(db, agora)
    expect(db.get('SELECT COUNT(*) AS n FROM linha')).toEqual(n)
    expect(db.get('SELECT COUNT(*) AS n FROM linha WHERE em > ?', agora)).toEqual({ n: 0 })
  })
  test('visão inválida é 400', async () => expect((await api('/caixa?eu=1&visao=x')).s).toBe(400))
})

describe('entrada', () => {
  test('mensagem repetida não duplica', async () => {
    const a = await entrar('Oi', { externoId: 'igual' })
    const b = await entrar('Oi', { externoId: 'igual' })
    expect(b).toEqual({ conversaId: a.conversaId, duplicada: true })
    expect(nomes(await ver(a.conversaId)).filter((t) => t === 'cliente')).toHaveLength(1)
  })
  test('continua a conversa aberta, reabre a recente e abre outra depois do prazo', async () => {
    const a = await entrar('Oi')
    expect((await entrar('Tem alguém?')).conversaId).toBe(a.conversaId)
    await post(`/conversas/${a.conversaId}/status`, { por: 1, status: 'resolvida' })
    agora += 6 * 86_400_000
    expect((await entrar('Voltei')).conversaId).toBe(a.conversaId)
    expect(nomes(await ver(a.conversaId))).toContain('aberta')
    await post(`/conversas/${a.conversaId}/status`, { por: 1, status: 'resolvida' })
    agora += 8 * 86_400_000
    expect((await entrar('De novo')).conversaId).not.toBe(a.conversaId)
  })
  test('e-mail junta com o cadastro; nome igual em outro canal, não', async () => {
    const x = await entrar('Oi', { canal: 'email', remetente: 'HELENA.VIDAL@example.com', nome: 'H. Vidal' })
    expect((await ver(x.conversaId)).cliente.id).toBe(1)
    const y = await entrar('Oi', { canal: 'mercadao', remetente: 'comprador-1', nome: 'Helena Vidal' })
    expect((await ver(y.conversaId)).cliente.id).not.toBe(1)
    expect((await post('/entrada', { canal: 'email', remetente: 'sem arroba', nome: 'X', texto: 'Oi', externoId: 'z' })).s).toBe(400)
  })
  test('automação encadeia, e a fila automática distribui', async () => {
    const d = await ver((await entrar('Quero cancelar meu pedido')).conversaId)
    expect(d.etiquetas).toEqual([6])
    expect(d.conversa.prioridade).toBe('alta')
    expect(nomes(d)).toContain('nota')
    expect(d.conversa.pessoa_id).not.toBeNull()
  })
  test('fora do expediente o robô responde uma vez, e isso não para o relógio', async () => {
    agora = Date.parse('2026-06-02T22:00:00-03:00')
    const { conversaId } = await entrar('Oi')
    await entrar('Alguém?')
    agora = Date.parse('2026-06-03T08:20:00-03:00')
    const d = await ver(conversaId)
    expect(nomes(d).filter((t) => t === 'robo')).toHaveLength(1)
    expect(d.sla.resposta?.consumido).toBe(20 * MIN)
  })
  test('SAIR tira das campanhas e não vira trabalho; no meio do atendimento, a conversa segue', async () => {
    const so = await ver((await entrar('sair')).conversaId)
    expect(so.cliente.saiuEm).toBe(agora)
    expect(so.conversa.status).toBe('resolvida')
    const b = await entrar('Oi', { remetente: 'outro' })
    await entrar('Sair', { remetente: 'outro' })
    expect((await ver(b.conversaId)).conversa.status).toBe('aberta')
  })
})

describe('resposta', () => {
  test('quem responde assume, e a variável é trocada', async () => {
    const { conversaId } = await entrar('Pergunta', { canal: 'mercadao', remetente: 'c-1' })
    expect((await ver(conversaId)).conversa.pessoa_id).toBeNull()
    expect((await enviar(conversaId, { por: 3, texto: '{{saudacao}}, {{cliente}}! Sou {{atendente}}.' })).s).toBe(201)
    const d = await ver(conversaId)
    expect(d.conversa.pessoa_id).toBe(3)
    expect(d.linhas.at(-1)!.texto).toBe('Bom dia, Zuleica! Sou Dora.')
    expect(d.sla.resposta).toBeNull()
  })
  test('recusa variável vazia, contato no marketplace e JSON quebrado', async () => {
    const { conversaId } = await entrar('Oi', { canal: 'mercadao', remetente: 'c-2' })
    expect((await enviar(conversaId, { texto: 'Pedido {{pedido}}' })).d.erro).toBe('Falta preencher: pedido')
    expect((await enviar(conversaId, { texto: 'Me liga: (11) 90000-0001' })).s).toBe(422)
    expect((await app.request(`/api/conversas/${conversaId}/mensagens`, { method: 'POST', body: '{' })).status).toBe(400)
    expect(nomes(await ver(conversaId))).not.toContain('equipe')
    expect((await enviar(99999)).s).toBe(404)
  })
  test('avisa quando um colega respondeu antes', async () => {
    const { conversaId } = await entrar('Oi')
    const visto = (await ver(conversaId)).linhas.at(-1)!.id
    await enviar(conversaId, { por: 1, vistoAte: visto })
    const r = await enviar(conversaId, { por: 3, vistoAte: visto })
    expect([r.s, r.d.erro]).toEqual([409, 'Bianca respondeu enquanto você escrevia'])
    expect((await enviar(conversaId, { por: 1, vistoAte: visto })).s).toBe(201)
  })
  test('não deixa pausar com o cliente esperando', async () => {
    const { conversaId } = await entrar('Oi')
    expect((await post(`/conversas/${conversaId}/status`, { por: 1, status: 'aguardando' })).s).toBe(409)
    await enviar(conversaId, { depois: 'aguardando' })
    agora += 90 * MIN
    expect((await ver(conversaId)).sla).toMatchObject({ status: 'aguardando', resolucao: { consumido: 0 } })
  })
  test('cliente simulado responde só depois do atraso, e desligado não responde', async () => {
    const { conversaId } = await entrar('Oi')
    await enviar(conversaId, { texto: 'Pode mandar uma foto?', depois: 'aguardando' })
    expect((await ver(conversaId)).digitando).toBe(true)
    await post('/batida')
    expect((await ver(conversaId)).conversa.status).toBe('aguardando')
    agora += MIN
    await post('/batida'); await post('/batida')
    const d = await ver(conversaId)
    expect(d.linhas.filter((l) => l.tipo === 'cliente')).toHaveLength(2)
    expect(d.conversa.status).toBe('aberta')
    await enviar(conversaId)
    await post(`/conversas/${conversaId}/simulador`, { ligado: false })
    expect((await ver(conversaId)).digitando).toBe(false)
  })
})

describe('fila e transferência', () => {
  test('próxima puxa a mais urgente das filas da pessoa', async () => {
    const esperada = (await caixa('&visao=fila')).itens.find((i) => [2, 3].includes(i.filaId))!
    expect((await post('/proxima', { por: 3 })).d.id).toBe(esperada.id)
    expect((await ver(esperada.id)).conversa.pessoa_id).toBe(3)
    db.run('UPDATE conversa SET pessoa_id = 1 WHERE pessoa_id IS NULL')
    expect((await post('/proxima', { por: 3 })).s).toBe(409)
  })
  test('transfere para pessoa disponível, com motivo na linha do tempo', async () => {
    const id = (await caixa('&visao=minhas')).itens[0]!.id
    expect((await post(`/conversas/${id}/transferir`, { por: 1, pessoaId: 4 })).d.erro).toMatch(/ausente/)
    expect((await post(`/conversas/${id}/transferir`, { por: 1, pessoaId: 1 })).s).toBe(409)
    expect((await post(`/conversas/${id}/transferir`, { por: 1 })).s).toBe(400)
    await post(`/conversas/${id}/transferir`, { por: 1, pessoaId: 3, motivo: 'conhece o caso' })
    expect((await ver(id)).linhas.at(-1)!.texto).toBe('Bianca Prado transferiu para Dora Fontes: conhece o caso')
  })
  test('fila automática não devolve para quem transferiu', async () => {
    db.run('UPDATE pessoa SET disponivel = 0 WHERE id <> 1')
    const id = (await caixa('&visao=minhas')).itens[0]!.id
    await post(`/conversas/${id}/transferir`, { por: 1, filaId: 1 })
    expect((await ver(id)).conversa).toMatchObject({ pessoa_id: null, fila_id: 1 })
  })
  test('SLA em risco avisa uma vez por espera', async () => {
    const { conversaId } = await entrar('Oi')
    agora += 50 * MIN
    await post('/batida'); await post('/batida')
    expect((await ver(conversaId)).etiquetas).toContain(5)
    expect(db.all("SELECT 1 FROM execucao x JOIN regra r ON r.id = x.regra_id WHERE r.nome = 'Prazo perto do fim' AND x.conversa_id = ?", conversaId)).toHaveLength(1)
  })
})

describe('funil', () => {
  test('move, reordena sem zerar o tempo parado e fecha', async () => {
    const q = (await api<{ negocios: { id: number; etapaId: number; movidoEm: number; status: string }[] }>('/funil')).d
    const n = q.negocios.find((x) => x.etapaId === 1 && x.status === 'aberto')!
    await post(`/negocios/${n.id}/mover`, { etapaId: 1, indice: 2 })
    expect(db.get('SELECT movido_em AS m, posicao AS p FROM negocio WHERE id = ?', n.id)).toEqual({ m: n.movidoEm, p: 2 })
    await post(`/negocios/${n.id}/mover`, { etapaId: 2, indice: 0 })
    expect(db.get('SELECT movido_em AS m, posicao AS p FROM negocio WHERE id = ?', n.id)).toEqual({ m: agora, p: 0 })
    expect((await post(`/negocios/${n.id}/fechar`, { resultado: 'perdido' })).s).toBe(400)
    expect((await post(`/negocios/${n.id}/fechar`, { resultado: 'ganho' })).s).toBe(200)
    expect((await post(`/negocios/${n.id}/mover`, { etapaId: 3, indice: 0 })).s).toBe(409)
    expect((await post(`/negocios/${n.id}/reabrir`)).s).toBe(200)
  })
  test('não liga negócio à conversa de outro cliente', async () => {
    const daHelena = (await caixa('&visao=minhas')).itens[0]!.id
    const x = { pessoaId: 1, titulo: 'X', valor: 100, etapaId: 1, conversaId: daHelena }
    expect((await post('/negocios', { ...x, clienteId: 2 })).s).toBe(422)
    expect((await post('/negocios', { ...x, clienteId: 1 })).s).toBe(201)
    expect((await post('/negocios', { clienteId: 2, pessoaId: null, titulo: 'X', valor: 1.5, etapaId: 1 })).s).toBe(400)
  })
})

describe('automações', () => {
  const regra = { nome: 'Teste', ativa: true, gatilho: { tipo: 'mensagem_cliente' }, condicoes: [], acoes: [{ tipo: 'etiquetar', valor: '4' }] }
  test('grava, aponta laço e recusa alvo inexistente ou valor errado', async () => {
    expect((await api<{ lacos: number[][] }>('/regras')).d.lacos).toHaveLength(1)
    expect((await post('/regras', regra)).s).toBe(201)
    expect((await post('/regras', { ...regra, acoes: [{ tipo: 'fila', valor: '99' }] })).s).toBe(422)
    expect((await post('/regras', { ...regra, acoes: [{ tipo: 'prioridade', valor: 'altíssima' }] })).s).toBe(400)
    expect((await post('/regras', { ...regra, acoes: [] })).s).toBe(400)
  })
  test('ensaio mostra os efeitos e não grava', async () => {
    const antes = db.get('SELECT COUNT(*) AS n FROM conversa_etiqueta')
    const id = (await caixa('&visao=minhas')).itens[0]!.id
    const r = await post<{ efeitos: { acao: { valor: string } }[] }>('/regras/ensaio', { ...regra, id: null, conversaId: id })
    expect(r.d.efeitos.some((e) => e.acao.valor === '4')).toBe(true)
    expect(db.get('SELECT COUNT(*) AS n FROM conversa_etiqueta')).toEqual(antes)
  })
  test('etiqueta usada por regra não se apaga', async () => {
    expect((await api('/etiquetas/6', 'DELETE')).s).toBe(409)
    expect((await api('/etiquetas/4', 'DELETE')).s).toBe(200)
  })
})

describe('campanhas', () => {
  test('quem sai depois da prévia não recebe, e não se envia duas vezes', async () => {
    const { id } = (await post('/campanhas', { nome: 'Teste', texto: 'Oi, {{cliente}}', filtro: {} })).d
    const p = (await post<{ recebem: { id: number }[]; exclusoes: Record<string, number> }>('/campanhas/previa', { texto: '', filtro: {} })).d
    expect(p.exclusoes.saiu).toBeGreaterThan(0)
    db.run('UPDATE cliente SET saiu_em = ? WHERE id = ?', agora, p.recebem[0]!.id)
    expect((await post(`/campanhas/${id}/enviar`, { esperados: p.recebem.length })).d).toMatchObject({ enviados: p.recebem.length - 1 })
    expect(db.get('SELECT 1 FROM campanha_envio WHERE campanha_id = ? AND cliente_id = ?', id, p.recebem[0]!.id)).toBeUndefined()
    expect((await post(`/campanhas/${id}/enviar`, { esperados: 99 })).s).toBe(409)
    expect((await api(`/campanhas/${id}`, 'DELETE')).s).toBe(409)
    agora += 2 * MIN
    await post('/batida')
    const c = (await api<{ id: number; respostas: number; saidas: number }[]>('/campanhas')).d.find((x) => x.id === id)!
    expect(c.respostas).toBeGreaterThan(0)
    expect(db.get('SELECT COUNT(*) AS n FROM conversa WHERE campanha_id = ?', id)).toEqual({ n: c.respostas })
  })
  test('público maior que o conferido pede nova conferência', async () => {
    const { id } = (await post('/campanhas', { nome: 'Teste', texto: 'Oi', filtro: {} })).d
    expect((await post(`/campanhas/${id}/enviar`, { esperados: 1 })).d.erro).toMatch(/cresceu/)
  })
  test('variável desconhecida não passa', async () => expect((await post('/campanhas', { nome: 'T', texto: '{{cupom}}', filtro: {} })).s).toBe(422))
})

describe('cadastro, ajustes e desempenho', () => {
  test('ficha reúne a história em ordem', async () => {
    const f = (await api<{ marcos: { em: number; tipo: string }[] }>('/clientes/1')).d
    expect(f.marcos.map((m) => m.em)).toEqual([...f.marcos.map((m) => m.em)].sort((a, b) => b - a))
    expect(f.marcos.at(-1)!.tipo).toBe('cadastro')
    expect((await api('/clientes/999')).s).toBe(404)
  })
  test('e-mail de outro cliente é conflito', async () => {
    const x = { nome: 'Helena', email: 'otavio.brandao@example.com', telefone: '', cidade: '', uf: 'sp', recebe: true }
    expect((await api('/clientes/1', 'PATCH', x)).s).toBe(409)
    expect((await api('/clientes/1', 'PATCH', { ...x, email: '' })).s).toBe(200)
  })
  test('configuração incoerente é recusada, e a nova vale na hora', async () => {
    const { expediente, metas, reabrirDias } = lerConfig(db)
    expect((await api('/config', 'PUT', { expediente: { ...expediente, semana: Array(7).fill([]) }, metas, reabrirDias })).s).toBe(422)
    expect((await api('/config', 'PUT', { expediente, metas: { ...metas, urgente: metas.baixa }, reabrirDias })).s).toBe(422)
    const { conversaId } = await entrar('Oi')
    agora += 45 * MIN
    expect((await ver(conversaId)).sla.resposta?.situacao).toBe('risco')
    gravarConfig(db, { metas: { ...metas, normal: { respostaMin: 40, resolucaoMin: 960 } } })
    expect((await ver(conversaId)).sla.resposta?.situacao).toBe('estourado')
  })
  test('desempenho separa por pessoa e soma o geral', async () => {
    type M = { n: number; mediana: number; p90: number }
    const d = (await api<{ geral: M; pessoas: M[]; canais: M[]; dias: unknown[] }>('/desempenho?dias=30')).d
    expect(d.pessoas.reduce((s, p) => s + p.n, 0)).toBe(d.geral.n)
    expect(d.canais.reduce((s, p) => s + p.n, 0)).toBe(d.geral.n)
    expect(d.pessoas.every((p) => p.p90 >= p.mediana)).toBe(true)
    expect(d.dias).toHaveLength(30)
    expect((await api('/desempenho?dias=0')).s).toBe(400)
  })
  test('contato simulado abre conversa', async () => {
    const r = await post<{ conversaId: number }>('/simular')
    expect(r.s).toBe(201)
    expect((await ver(r.d.conversaId)).conversa.status).toBe('aberta')
  })
})

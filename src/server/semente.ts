import type { Acao, Condicao, Gatilho } from '../core/automacao.ts'
import type { CanalId } from '../core/canais.ts'
import { MIN, somarUteis, subtrairUteis, type Expediente } from '../core/expediente.ts'
import { gravarConfig } from './config.ts'
import type { TipoLinha } from './conversas.ts'
import type { Db } from './db.ts'
import type { Exclusoes } from './rotas/campanhas.ts'
import { ATIVAS, CLIENTES, HISTORICO, PRODUTOS } from './semente-textos.ts'

const DIA = 86_400_000
/** Gerador determinístico (mulberry32): a mesma semente dá sempre a mesma base. */
function sorteio(semente: number) {
  let a = semente
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const semAcento = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Só entra com o banco vazio. As horas são contadas para trás em tempo útil, então os prazos ficam iguais a qualquer hora do dia. */
export function semear(db: Db, agora = Date.now()) {
  if (db.get('SELECT 1 FROM pessoa LIMIT 1')) return
  const r = sorteio(20)
  const um = <T>(l: readonly T[]) => l[Math.floor(r() * l.length)]!
  const util = [{ de: 480, ate: 1080 }]
  const ano = new Date(agora).getUTCFullYear()
  const expediente: Expediente = { fusoMin: -180, semana: [[], util, util, util, util, util, [{ de: 540, ate: 780 }]], feriados: [`${ano}-12-25`, `${ano + 1}-01-01`] }
  const atras = (min: number) => subtrairUteis(expediente, agora, min * MIN)!

  db.tx(() => {
    gravarConfig(db, {
      loja: 'Viveiro Samambaia', expediente, reabrirDias: 7, filaDoCanal: { chat: 1, email: 2, mercadao: 2 },
      metas: { urgente: { respostaMin: 15, resolucaoMin: 240 }, alta: { respostaMin: 30, resolucaoMin: 480 }, normal: { respostaMin: 60, resolucaoMin: 960 }, baixa: { respostaMin: 240, resolucaoMin: 2400 } },
    })
    for (const [nome, auto] of [['Vendas', 1], ['Pós-venda', 0], ['Entregas', 0]] as const) db.run('INSERT INTO fila (nome, automatica) VALUES (?,?)', nome, auto)
    const equipe: [string, number, number, number[]][] = [['Bianca Prado', 1, 8, [1, 2, 3]], ['Caio Meireles', 1, 2, [1]], ['Dora Fontes', 1, 6, [2, 3]], ['Igor Sales', 0, 5, [1, 3]]]
    equipe.forEach(([nome, disponivel, capacidade, filas], i) => {
      db.run('INSERT INTO pessoa (nome, disponivel, capacidade, ultima_em) VALUES (?,?,?,?)', nome, disponivel, capacidade, atras(20 + i * 15))
      for (const f of filas) db.run('INSERT INTO fila_pessoa (fila_id, pessoa_id) VALUES (?,?)', f, i + 1)
    })
    for (const [nome, cor] of [['Troca', '#c2571c'], ['Entrega', '#2f6fb0'], ['Orçamento', '#2b8a6f'], ['Cuidados', '#6f8f1f'], ['Atenção', '#c03a5b'], ['Cancelamento', '#8a4bb0'], ['Prioritário', '#a67a00']]) db.run('INSERT INTO etiqueta (nome, cor) VALUES (?,?)', nome!, cor!)
    for (const [atalho, titulo, texto] of [
      ['ola', 'Saudação', '{{saudacao}}, {{cliente}}! Aqui é {{atendente}}, do {{loja}}. Como posso ajudar?'],
      ['foto', 'Pedir foto', '{{cliente}}, consegue mandar uma foto da planta inteira e outra da folha de perto?'],
      ['pedido', 'Situação do pedido', '{{cliente}}, o pedido {{pedido}} está {{pedido.status}}. Assim que mudar eu aviso por aqui.'],
      ['troca', 'Abrir troca', 'Vou abrir a troca do pedido {{pedido}}. Enviamos outro sem custo e a coleta do primeiro fica por nossa conta.'],
      ['rega', 'Orientação de rega', 'Coloque o dedo na terra: se os dois primeiros centímetros estiverem secos, regue até escorrer. Senão, espere mais um dia.'],
      ['tchau', 'Encerrar', 'Posso ajudar em mais alguma coisa, {{cliente}}?'],
    ]) db.run('INSERT INTO resposta_pronta (atalho, titulo, texto) VALUES (?,?,?)', atalho!, titulo!, texto!)

    CLIENTES.forEach(([nome, cidade, uf, canal], i) => {
      const email = canal === 'mercadao' ? null : `${semAcento(nome).replace(' ', '.')}@example.com`
      const fone = canal === 'mercadao' ? null : `(11) 90000-00${String(i + 1).padStart(2, '0')}`
      const { id } = db.run('INSERT INTO cliente (nome, email, telefone, cidade, uf, criado_em) VALUES (?,?,?,?,?,?)', nome, email, fone, cidade, uf, agora)
      const externo = { chat: `visitante-${1000 + i}`, email: email ?? '', mercadao: `comprador-${7000 + i}` }
      db.run('INSERT INTO identidade (canal, externo, cliente_id) VALUES (?,?,?)', canal, externo[canal], id)
      if (canal === 'chat' && i % 3 === 0) db.run('INSERT INTO identidade (canal, externo, cliente_id) VALUES (?,?,?)', 'email', email, id)
    })

    let numero = 1000
    const pedido = (cliente: number, dias: number, item = um(PRODUTOS), status?: string) => {
      const canal = CLIENTES[cliente - 1]![3]
      const total = item[2] * (r() < 0.25 ? 2 : 1)
      return db.run('INSERT INTO pedido (cliente_id, numero, canal, item, categoria, total, status, em) VALUES (?,?,?,?,?,?,?,?)', cliente, `VS-${++numero}`, canal, item[0], item[1], total,
        status ?? (dias < 3 ? 'Em separação' : dias < 7 ? 'Em trânsito' : 'Entregue'), agora - Math.round(dias * DIA)).id
    }
    CLIENTES.forEach((_, i) => { for (let n = Math.floor(r() * 4) + (i % 9 === 8 ? 0 : 1); n > 0; n--) pedido(i + 1, 12 + r() * 260) })
    const doProblema = new Map([[1, pedido(1, 6.2, PRODUTOS[5], 'Entregue')], [6, pedido(6, 5.4, PRODUTOS[1])], [3, pedido(3, 6.8, PRODUTOS[9], 'Entregue')], [9, pedido(9, 1.3, PRODUTOS[6], 'Em trânsito')], [5, pedido(5, 31, PRODUTOS[2])], [15, pedido(15, 8, PRODUTOS[5])], [13, pedido(13, 2.1, PRODUTOS[4])]])

    const linha = (conversa: number, tipo: TipoLinha, texto: string, em: number, pessoa: number | null = null) => db.run('INSERT INTO linha (conversa_id, tipo, texto, em, pessoa_id) VALUES (?,?,?,?,?)', conversa, tipo, texto, em, pessoa)
    const abrir = (c: { cliente: number; canal: CanalId; assunto: string; status: string; prioridade: string; fila: number; pessoa: number | null; em: number; fim: number; risco?: number }) =>
      db.run('INSERT INTO conversa (cliente_id, canal, assunto, status, prioridade, fila_id, pessoa_id, pedido_id, criada_em, mudou_em, risco_avisado) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        c.cliente, c.canal, c.assunto, c.status, c.prioridade, c.fila, c.pessoa, doProblema.get(c.cliente) ?? null, c.em, c.fim, c.risco ?? 0).id

    // Histórico: respostas com atraso log-normal, num ritmo próprio de cada pessoa.
    const ritmo = [13, 34, 21, 46]
    const inicios = Array.from({ length: 120 }, () => 1000 + r() * 12_500).sort((a, b) => b - a)
    for (const inicio of inicios) {
      const cliente = 1 + Math.floor(r() * CLIENTES.length)
      const [assunto, pergunta, resposta, volta, desfecho, etiqueta] = um(HISTORICO)
      const pessoa = 1 + Math.floor(r() * 4)
      const atraso = () => Math.min(300, ritmo[pessoa - 1]! * Math.exp(0.75 * Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()))) * MIN
      const t0 = atras(inicio)
      const t1 = somarUteis(expediente, t0, atraso())!
      const t2 = somarUteis(expediente, t1, (10 + r() * 200) * MIN)!
      const t3 = somarUteis(expediente, t2, atraso())!
      const id = abrir({ cliente, canal: CLIENTES[cliente - 1]![3], assunto, status: 'resolvida', prioridade: r() < 0.15 ? 'alta' : r() < 0.2 ? 'baixa' : 'normal', fila: 1 + Math.floor(r() * 3), pessoa, em: t0, fim: t3 })
      linha(id, 'cliente', pergunta, t0)
      linha(id, 'equipe', resposta, t1, pessoa)
      linha(id, 'aguardando', 'Aguardando cliente', t1, pessoa)
      linha(id, 'cliente', volta, t2)
      linha(id, 'equipe', desfecho, t3, pessoa)
      linha(id, 'resolvida', 'Resolvida', t3, pessoa)
      if (etiqueta) db.run('INSERT INTO conversa_etiqueta (conversa_id, etiqueta_id) VALUES (?,?)', id, etiqueta)
    }

    const conversas = new Map<number, number>()
    for (const a of ATIVAS) {
      const ultima = a.falas.at(-1)!
      const id = abrir({ ...a, status: ultima[1] === 'aguardando' ? 'aguardando' : 'aberta', em: atras(a.falas[0]![0]), fim: atras(ultima[0]), risco: 1 })
      conversas.set(a.cliente, id)
      for (const [min, tipo, texto, pessoa] of a.falas) linha(id, tipo, texto, atras(min), pessoa ?? null)
      for (const e of a.etiquetas) db.run('INSERT INTO conversa_etiqueta (conversa_id, etiqueta_id) VALUES (?,?)', id, e)
    }

    const regra = (nome: string, gatilho: Gatilho, condicoes: Condicao[], acoes: Acao[], ativa = 1) => db.run('INSERT INTO regra (nome, ativa, definicao) VALUES (?,?,?)', nome, ativa, JSON.stringify({ gatilho, condicoes, acoes })).id
    const chegou: Gatilho = { tipo: 'mensagem_cliente' }
    const fala = (valor: string): Condicao => ({ campo: 'texto', op: 'e', valor })
    const troca = regra('Troca ou defeito', chegou, [fala('trinc*, quebr*, defeito, troca, trocar, devol*')], [{ tipo: 'etiquetar', valor: '1' }, { tipo: 'prioridade', valor: 'alta' }])
    const cancela = regra('Cliente quer cancelar', chegou, [fala('cancel*, desist*')], [{ tipo: 'etiquetar', valor: '6' }])
    const retencao = regra('Cancelamento pede retenção', { tipo: 'etiqueta_adicionada', valor: '6' }, [], [{ tipo: 'prioridade', valor: 'alta' }, { tipo: 'nota', valor: 'Antes de cancelar, ofereça reenvio ou crédito.' }])
    const orcamento = regra('Orçamento vai para Vendas', chegou, [fala('orçamento, atacado, quantidade'), { campo: 'dono', op: 'e', valor: 'sem' }], [{ tipo: 'etiquetar', valor: '3' }, { tipo: 'fila', valor: '1' }])
    regra('Fora do expediente', { tipo: 'conversa_criada' }, [{ campo: 'expediente', op: 'e', valor: 'fechado' }], [{ tipo: 'responder', valor: '{{saudacao}}, {{cliente}}! Recebemos sua mensagem e respondemos assim que a equipe voltar.' }])
    const risco = regra('Prazo perto do fim', { tipo: 'sla_em_risco' }, [], [{ tipo: 'etiquetar', valor: '5' }])
    regra('Alta ganha etiqueta', { tipo: 'prioridade_mudou', valor: 'alta' }, [{ campo: 'canal', op: 'e', valor: 'email' }], [{ tipo: 'etiquetar', valor: '7' }])
    regra('Prioritário sobe para alta', { tipo: 'etiqueta_adicionada', valor: '7' }, [], [{ tipo: 'prioridade', valor: 'alta' }])
    const rodou = (regraId: number, cliente: number, min: number) => db.run("INSERT INTO execucao (regra_id, conversa_id, em, resultado) VALUES (?,?,?,'rodou')", regraId, conversas.get(cliente)!, atras(min))
    rodou(troca, 15, 420); rodou(troca, 1, 402); rodou(cancela, 6, 140); rodou(retencao, 6, 140); rodou(orcamento, 2, 610); rodou(troca, 3, 21); rodou(risco, 9, 7); rodou(risco, 1, 10)

    for (const [nome, chance, parado] of [['Novo', 10, 2], ['Conversa', 30, 5], ['Proposta', 55, 6], ['Fechamento', 80, 4]] as const) db.run('INSERT INTO etapa (nome, chance, parado_dias) VALUES (?,?,?)', nome, chance, parado)
    /** cliente, título, centavos, etapa, dias na etapa, pessoa, status, motivo */
    const negocios: [number, string, number, number, number, number, string?, string?][] = [
      [10, 'Vasos autoirrigáveis', 38940, 1, 0.1, 2], [20, 'Jardim de varanda', 124000, 1, 1.2, 1], [26, 'Plantas para cafeteria', 268000, 1, 3.4, 4],
      [2, '40 vasos para escritório', 486000, 2, 1.1, 1], [23, 'Parede verde', 712000, 2, 6.3, 2], [31, 'Presentes de fim de ano', 158000, 2, 2, 1],
      [11, '80 suculentas para casamento', 71200, 3, 0.5, 1], [19, 'Paisagismo de clínica', 943000, 3, 8.1, 3], [34, 'Reposição mensal', 89000, 3, 2.7, 4],
      [7, 'Vasos assinados', 320000, 4, 1.8, 4], [25, 'Decoração de evento', 214500, 4, 3.1, 1],
      [16, 'Recepção do consultório', 176000, 4, 9, 2, 'ganho'], [29, 'Hortas para cobertura', 402000, 3, 12, 1, 'ganho'], [33, 'Terrários para brinde', 98000, 3, 15, 3, 'perdido', 'Preço'], [13, 'Jardim interno', 530000, 2, 20, 2, 'perdido', 'Adiou o projeto'],
    ]
    negocios.forEach(([cliente, titulo, valor, etapa, dias, pessoa, status = 'aberto', motivo], i) => {
      const em = Math.round(agora - dias * DIA)
      db.run('INSERT INTO negocio (cliente_id, conversa_id, pessoa_id, titulo, valor, etapa_id, posicao, status, motivo, criado_em, movido_em, fechado_em) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
        cliente, conversas.get(cliente) ?? null, pessoa, titulo, valor, etapa, i, status, motivo ?? null, em - etapa * 2 * DIA, em, status === 'aberto' ? null : em)
    })

    const campanha = (nome: string, texto: string, filtro: object, dias: number | null, alvo: number[] = []) => {
      const em = dias === null ? null : agora - dias * DIA
      const { id } = db.run('INSERT INTO campanha (nome, texto, filtro, criada_em, enviada_em) VALUES (?,?,?,?,?)', nome, texto, JSON.stringify(filtro), (em ?? agora) - DIA, em)
      if (em === null) return
      const fora: Exclusoes = {}
      for (const n of alvo) {
        const k = db.get<{ email: string | null; saiu_em: number | null }>('SELECT email, saiu_em FROM cliente WHERE id = ?', n)!
        const motivo = k.saiu_em ? 'saiu' : k.email ? null : 'sem_email'
        if (motivo) { fora[motivo] = (fora[motivo] ?? 0) + 1; continue }
        const sorte = r()
        const saiu = sorte < 0.1 ? em + 3_600_000 : null
        if (saiu) db.run('UPDATE cliente SET saiu_em = COALESCE(saiu_em, ?) WHERE id = ?', saiu, n)
        db.run('INSERT INTO campanha_envio (campanha_id, cliente_id, em, respondeu_em, saiu_em) VALUES (?,?,?,?,?)', id, n, em, sorte < 0.32 ? em + 3_600_000 : null, saiu)
      }
      db.run('UPDATE campanha SET exclusoes = ? WHERE id = ?', JSON.stringify(fora), id)
    }
    campanha('Cuidados no calor', 'Oi, {{cliente}}! O calor pede rega cedo e sombra à tarde. Montamos um guia rápido para as suas plantas.', { categoria: 'Folhagens' }, 24, db.all<{ id: number }>("SELECT DISTINCT cliente_id AS id FROM pedido WHERE categoria = 'Folhagens' AND em < ? ORDER BY 1", agora - 24 * DIA).map((l) => l.id))
    campanha('Semana das suculentas', '{{cliente}}, as suculentas novas chegaram. Responda este e-mail e separamos as suas.', { uf: 'SP' }, 4, db.all<{ id: number }>("SELECT id FROM cliente WHERE uf = 'SP' ORDER BY id").map((l) => l.id))
    campanha('Saudade de você', 'Oi, {{cliente|tudo bem}}! Faz tempo que você não passa pelo {{loja}}. Que tal uma folhagem nova? O frete é por nossa conta esta semana.', { semComprarHa: 45 }, null)

    db.exec(`UPDATE cliente SET criado_em = MIN(criado_em,
      COALESCE((SELECT MIN(em) FROM pedido WHERE cliente_id = cliente.id), criado_em), COALESCE((SELECT MIN(criada_em) FROM conversa WHERE cliente_id = cliente.id), criado_em),
      COALESCE((SELECT MIN(em) FROM campanha_envio WHERE cliente_id = cliente.id), criado_em), COALESCE((SELECT MIN(criado_em) FROM negocio WHERE cliente_id = cliente.id), criado_em)) - 60000`)
  })
}

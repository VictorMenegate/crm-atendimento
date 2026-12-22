import { Hono } from 'hono'
import { z } from 'zod'
import { executar, lacos, type Passo, type Regra } from '../../core/automacao.ts'
import type { Db } from '../db.ts'
import type { Ctx } from '../app.ts'
import { lerConfig } from '../config.ts'
import { acharConversa, descansos, lerRegras, situacaoDe } from '../conversas.ts'
import { canal, corpo, curto, id, longo, param, prioridade, status } from '../entrada.ts'
import { ErroDeRegra } from '../erros.ts'

export interface Execucao { id: number; regraId: number; conversaId: number; cliente: string; em: number; resultado: Passo['resultado'] }
export interface PainelDeRegras { regras: (Regra & { rodou: number; ultimaEm: number | null })[]; lacos: number[][]; execucoes: Execucao[] }

const numero = z.string().regex(/^\d+$/, 'Escolha um valor')
const definicao = z.object({
  gatilho: z.discriminatedUnion('tipo', [
    z.object({ tipo: z.enum(['conversa_criada', 'mensagem_cliente', 'sla_em_risco']) }),
    z.object({ tipo: z.literal('etiqueta_adicionada'), valor: numero.optional() }),
    z.object({ tipo: z.literal('prioridade_mudou'), valor: prioridade.optional() }),
    z.object({ tipo: z.literal('status_mudou'), valor: status.optional() }),
  ]),
  condicoes: z.array(z.intersection(z.object({ op: z.enum(['e', 'nao_e']) }), z.discriminatedUnion('campo', [
    z.object({ campo: z.literal('canal'), valor: canal }), z.object({ campo: z.literal('prioridade'), valor: prioridade }), z.object({ campo: z.literal('etiqueta'), valor: numero }),
    z.object({ campo: z.literal('texto'), valor: curto }), z.object({ campo: z.literal('expediente'), valor: z.enum(['aberto', 'fechado']) }), z.object({ campo: z.literal('dono'), valor: z.enum(['com', 'sem']) }),
  ]))).max(6),
  acoes: z.array(z.discriminatedUnion('tipo', [
    z.object({ tipo: z.enum(['etiquetar', 'desetiquetar', 'fila', 'atribuir']), valor: numero }), z.object({ tipo: z.literal('prioridade'), valor: prioridade }),
    z.object({ tipo: z.enum(['responder', 'nota']), valor: longo }), z.object({ tipo: z.literal('status'), valor: z.enum(['aberta', 'resolvida']) }),
  ])).min(1, 'Escolha ao menos uma ação').max(6),
})
const regra = definicao.extend({ nome: curto, ativa: z.boolean() })

const TABELA: Record<string, 'etiqueta' | 'fila' | 'pessoa'> = { etiqueta_adicionada: 'etiqueta', etiqueta: 'etiqueta', etiquetar: 'etiqueta', desetiquetar: 'etiqueta', fila: 'fila', atribuir: 'pessoa' }
function conferirAlvos(db: Db, d: z.output<typeof definicao>) {
  const alvos = [d.gatilho, ...d.condicoes.map((c) => ({ tipo: c.campo, valor: c.valor })), ...d.acoes] as { tipo: string; valor?: string }[]
  for (const a of alvos) {
    const tabela = TABELA[a.tipo]
    if (tabela && a.valor && !db.get(`SELECT 1 FROM ${tabela} WHERE id = ?`, Number(a.valor))) throw new ErroDeRegra(`Essa ${tabela} não existe mais`)
  }
}

export function rotasRegras({ db, agora }: Ctx) {
  const r = new Hono()
  const existe = (n: number) => { if (!db.get('SELECT 1 FROM regra WHERE id = ?', n)) throw new ErroDeRegra('Regra não encontrada', 404) }
  r.get('/regras', (c) => {
    const regras = lerRegras(db)
    const uso = new Map(db.all<{ id: number; rodou: number; ultimaEm: number }>("SELECT regra_id AS id, COUNT(*) AS rodou, MAX(em) AS ultimaEm FROM execucao WHERE resultado = 'rodou' GROUP BY regra_id").map((l) => [l.id, l]))
    return c.json({
      regras: regras.map((x) => ({ ...x, rodou: uso.get(x.id)?.rodou ?? 0, ultimaEm: uso.get(x.id)?.ultimaEm ?? null })), lacos: lacos(regras),
      execucoes: db.all('SELECT x.id, x.regra_id AS regraId, x.conversa_id AS conversaId, k.nome AS cliente, x.em, x.resultado FROM execucao x JOIN conversa c ON c.id = x.conversa_id JOIN cliente k ON k.id = c.cliente_id ORDER BY x.em DESC, x.id DESC LIMIT 12'),
    } satisfies PainelDeRegras)
  })
  r.post('/regras', async (c) => {
    const { nome, ativa, ...d } = await corpo(c, regra)
    conferirAlvos(db, d)
    return c.json({ id: db.run('INSERT INTO regra (nome, ativa, definicao) VALUES (?,?,?)', nome, ativa ? 1 : 0, JSON.stringify(d)).id }, 201)
  })
  r.put('/regras/:id', async (c) => {
    const { nome, ativa, ...d } = await corpo(c, regra)
    existe(param(c)); conferirAlvos(db, d)
    db.run('UPDATE regra SET nome = ?, ativa = ?, definicao = ? WHERE id = ?', nome, ativa ? 1 : 0, JSON.stringify(d), param(c))
    return c.json({ ok: true })
  })
  r.delete('/regras/:id', (c) => { existe(param(c)); db.run('DELETE FROM regra WHERE id = ?', param(c)); return c.json({ ok: true }) })
  /** Ensaio: o que aconteceria nesta conversa, sem gravar nada. */
  r.post('/regras/ensaio', async (c) => {
    const { id: editada, conversaId, ...resto } = await corpo(c, regra.extend({ id: id.nullable(), conversaId: id }))
    const v = acharConversa(db, conversaId)
    const t = agora()
    // A regra em edição entra ligada e no lugar da versão gravada.
    const nova: Regra = { ...resto, id: editada ?? 0, ativa: true } as Regra
    const todas = editada ? lerRegras(db).map((x) => (x.id === editada ? nova : x)) : [...lerRegras(db), nova]
    const g = resto.gatilho as { tipo: Regra['gatilho']['tipo']; valor?: string }
    const evento = { tipo: g.tipo, valor: g.valor ?? '' }
    const { efeitos, passos } = executar(todas, situacaoDe(db, v, lerConfig(db), t), evento, { agora: t, respondeuEm: descansos(db, v.id) })
    const nomes = Object.fromEntries(todas.map((x) => [x.id, x.nome]))
    return c.json({ efeitos, passos, nomes, lacos: lacos(todas) })
  })
  return r
}

import { Hono } from 'hono'
import { z } from 'zod'
import { CANAIS, type CanalId } from '../../core/canais.ts'
import { compararUrgencia, fita, type Prioridade, type Sla } from '../../core/sla.ts'
import type { Ctx } from '../app.ts'
import { lerConfig } from '../config.ts'
import { acharConversa, anotar, bater, disparar, distribuir, mudarStatus, nomeDaPessoa, receber, responder, slaDasConversas, transferir, variaveisDe, type Conversa, type TipoLinha } from '../conversas.ts'
import { canal, corpo, curto, id, longo, param, prioridade, status } from '../entrada.ts'
import { ErroDeRegra } from '../erros.ts'
import { NOVOS_CONTATOS } from '../semente-textos.ts'

export type Visao = 'minhas' | 'fila' | 'todas' | 'aguardando' | 'resolvidas'
export interface ItemDaCaixa {
  id: number; cliente: string; canal: CanalId; assunto: string; prioridade: Prioridade; pessoaId: number | null; filaId: number
  previa: string; previaDe: TipoLinha; mudouEm: number; etiquetas: number[]; sla: Sla
}
export interface Linha { id: number; tipo: TipoLinha; pessoaId: number | null; texto: string; em: number }
export interface Detalhe {
  conversa: Conversa; cliente: { id: number; nome: string; email: string | null; telefone: string | null; cidade: string; uf: string; saiuEm: number | null }
  linhas: Linha[]; etiquetas: number[]; sla: Sla; fita: ReturnType<typeof fita>; digitando: boolean; variaveis: Record<string, string | null | undefined>
  pedidos: { id: number; numero: string; item: string; total: number; status: string; em: number }[]
  negocios: { id: number; titulo: string; valor: number; etapa: string; status: string }[]
  outras: { id: number; assunto: string; status: string; mudouEm: number }[]
}

const ONDE: Record<Visao, string> = {
  minhas: "c.status = 'aberta' AND c.pessoa_id = ?1", fila: "c.status = 'aberta' AND c.pessoa_id IS NULL AND ?1 > 0", todas: "c.status = 'aberta' AND ?1 > 0",
  aguardando: "c.status = 'aguardando' AND ?1 > 0", resolvidas: "c.status = 'resolvida' AND ?1 > 0",
}

export function rotasCaixa({ db, agora }: Ctx) {
  const r = new Hono()

  r.get('/caixa', (c) => {
    const q = z.object({ visao: z.enum(['minhas', 'fila', 'todas', 'aguardando', 'resolvidas']).default('todas'), eu: z.coerce.number().int().positive(), q: z.string().trim().max(80).default(''), canal: canal.optional() })
      .parse({ visao: c.req.query('visao'), eu: c.req.query('eu'), q: c.req.query('q'), canal: c.req.query('canal') || undefined })
    const t = agora()
    const busca = `%${q.q.replace(/[\\%_]/g, '\\$&')}%`
    const linhas = db.all<Conversa & { cliente: string }>(`SELECT c.*, k.nome AS cliente FROM conversa c JOIN cliente k ON k.id = c.cliente_id
      WHERE ${ONDE[q.visao]} AND (?2 = '' OR c.canal = ?2)
        AND (?3 = '%%' OR k.nome LIKE ?3 ESCAPE '\\' OR c.assunto LIKE ?3 ESCAPE '\\' OR EXISTS (SELECT 1 FROM linha l WHERE l.conversa_id = c.id AND l.tipo IN ('cliente','equipe','nota') AND l.texto LIKE ?3 ESCAPE '\\'))
      ORDER BY c.mudou_em DESC LIMIT 100`, q.eu, q.canal ?? '', busca)
    const slas = slaDasConversas(db, lerConfig(db), linhas, t)
    const itens = linhas.map((l): ItemDaCaixa => {
      const p = db.get<{ texto: string; tipo: TipoLinha }>("SELECT texto, tipo FROM linha WHERE conversa_id = ? AND tipo IN ('cliente','equipe','robo') ORDER BY id DESC LIMIT 1", l.id)
      return {
        id: l.id, cliente: l.cliente, canal: l.canal, assunto: l.assunto, prioridade: l.prioridade, pessoaId: l.pessoa_id, filaId: l.fila_id, mudouEm: l.mudou_em,
        previa: p?.texto ?? '', previaDe: p?.tipo ?? 'cliente', sla: slas.get(l.id)!,
        etiquetas: db.all<{ e: number }>('SELECT etiqueta_id AS e FROM conversa_etiqueta WHERE conversa_id = ?', l.id).map((e) => e.e),
      }
    })
    if (q.visao !== 'resolvidas') itens.sort((a, b) => compararUrgencia(a.sla, b.sla))
    const contas = db.get<Record<Visao, number>>(`SELECT ${Object.entries(ONDE).map(([v, o]) => `COALESCE(SUM(${o}), 0) AS ${v}`).join(', ')} FROM conversa c`, q.eu)!
    return c.json({ itens, contas })
  })

  r.get('/conversas/:id', (c) => {
    const t = agora()
    const cfg = lerConfig(db)
    const conversa = acharConversa(db, param(c))
    const sla = slaDasConversas(db, cfg, [conversa], t).get(conversa.id)!
    const detalhe: Detalhe = {
      conversa, sla, fita: fita(sla), variaveis: variaveisDe(db, conversa, cfg, t),
      cliente: db.get('SELECT id, nome, email, telefone, cidade, uf, saiu_em AS saiuEm FROM cliente WHERE id = ?', conversa.cliente_id)!,
      linhas: db.all('SELECT id, tipo, pessoa_id AS pessoaId, texto, em FROM linha WHERE conversa_id = ? ORDER BY em, id', conversa.id),
      etiquetas: db.all<{ e: number }>('SELECT etiqueta_id AS e FROM conversa_etiqueta WHERE conversa_id = ?', conversa.id).map((e) => e.e),
      digitando: !!db.get('SELECT 1 FROM agenda WHERE conversa_id = ?', conversa.id),
      pedidos: db.all('SELECT id, numero, item, total, status, em FROM pedido WHERE cliente_id = ? ORDER BY em DESC LIMIT 4', conversa.cliente_id),
      negocios: db.all("SELECT n.id, n.titulo, n.valor, e.nome AS etapa, n.status FROM negocio n JOIN etapa e ON e.id = n.etapa_id WHERE n.cliente_id = ? ORDER BY n.status = 'aberto' DESC, n.id DESC LIMIT 4", conversa.cliente_id),
      outras: db.all('SELECT id, assunto, status, mudou_em AS mudouEm FROM conversa WHERE cliente_id = ? AND id <> ? ORDER BY mudou_em DESC LIMIT 4', conversa.cliente_id, conversa.id),
    }
    return c.json(detalhe)
  })

  r.post('/conversas/:id/mensagens', async (c) => {
    responder(db, param(c), await corpo(c, z.object({ por: id, texto: longo, depois: status, vistoAte: z.number().int().min(0) })), agora())
    return c.json({ ok: true }, 201)
  })
  r.post('/conversas/:id/notas', async (c) => {
    const n = await corpo(c, z.object({ por: id, texto: longo }))
    acharConversa(db, param(c)); nomeDaPessoa(db, n.por)
    return c.json({ id: db.tx(() => anotar(db, param(c), 'nota', n.texto, agora(), n.por)) }, 201)
  })
  r.post('/conversas/:id/status', async (c) => {
    const s = await corpo(c, z.object({ por: id, status }))
    mudarStatus(db, param(c), s.status, s.por, agora())
    return c.json({ ok: true })
  })
  r.post('/conversas/:id/prioridade', async (c) => {
    const p = await corpo(c, z.object({ por: id, prioridade }))
    db.tx(() => {
      const v = acharConversa(db, param(c))
      const autor = nomeDaPessoa(db, p.por)
      if (v.prioridade === p.prioridade) return
      // Meta nova, aviso novo.
      db.run('UPDATE conversa SET prioridade = ?, risco_avisado = 0 WHERE id = ?', p.prioridade, v.id)
      anotar(db, v.id, 'sistema', `${autor} mudou a prioridade para ${p.prioridade}`, agora(), p.por)
      disparar(db, v.id, { tipo: 'prioridade_mudou', valor: p.prioridade }, agora())
      distribuir(db, v.id, agora())
    })
    return c.json({ ok: true })
  })
  r.post('/conversas/:id/transferir', async (c) => {
    const t = await corpo(c, z.object({ por: id, pessoaId: id.optional(), filaId: id.optional(), motivo: z.string().trim().max(300).default('') })
      .refine((x) => (x.pessoaId === undefined) !== (x.filaId === undefined), 'Escolha uma pessoa ou uma fila'))
    transferir(db, param(c), t, agora())
    return c.json({ ok: true })
  })
  r.post('/conversas/:id/etiquetas', async (c) => {
    const { etiquetaId } = await corpo(c, z.object({ etiquetaId: id }))
    db.tx(() => {
      const v = acharConversa(db, param(c))
      if (!db.get('SELECT 1 FROM etiqueta WHERE id = ?', etiquetaId)) throw new ErroDeRegra('Etiqueta não encontrada', 404)
      if (!db.run('INSERT OR IGNORE INTO conversa_etiqueta (conversa_id, etiqueta_id) VALUES (?,?)', v.id, etiquetaId).mudou) return
      disparar(db, v.id, { tipo: 'etiqueta_adicionada', valor: String(etiquetaId) }, agora())
      distribuir(db, v.id, agora())
    })
    return c.json({ ok: true })
  })
  r.delete('/conversas/:id/etiquetas/:etiqueta', (c) => {
    db.run('DELETE FROM conversa_etiqueta WHERE conversa_id = ? AND etiqueta_id = ?', acharConversa(db, param(c)).id, param(c, 'etiqueta'))
    return c.json({ ok: true })
  })

  /** Puxa da fila a conversa mais urgente entre as filas da pessoa. */
  r.post('/proxima', async (c) => {
    const { por } = await corpo(c, z.object({ por: id }))
    const pega = db.tx(() => {
      const autor = nomeDaPessoa(db, por)
      const livres = db.all<Conversa>("SELECT c.* FROM conversa c JOIN fila_pessoa f ON f.fila_id = c.fila_id AND f.pessoa_id = ? WHERE c.status = 'aberta' AND c.pessoa_id IS NULL", por)
      if (!livres.length) throw new ErroDeRegra('Nada esperando nas suas filas', 409)
      const slas = slaDasConversas(db, lerConfig(db), livres, agora())
      const alvo = livres.sort((a, b) => compararUrgencia(slas.get(a.id)!, slas.get(b.id)!))[0]!.id
      transferir(db, alvo, { por, pessoaId: por, motivo: '' }, agora())
      return { id: alvo, autor }
    })
    return c.json({ id: pega.id })
  })

  /** Porta de entrada dos canais. `externoId` repetido não duplica mensagem. */
  r.post('/entrada', async (c) => {
    const m = await corpo(c, z.object({ canal, remetente: curto, nome: curto, texto: longo, assunto: z.string().trim().max(120).optional(), externoId: curto }))
    const chave = m.remetente.toLowerCase()
    const saida = db.tx(() => {
      let dono = db.get<{ id: number }>('SELECT cliente_id AS id FROM identidade WHERE canal = ? AND externo = ?', m.canal, chave)
      if (!dono) {
        // Só o e-mail identifica a mesma pessoa em outro canal; nome igual não basta para juntar cadastros.
        const email = m.canal === 'email' ? z.email('Remetente inválido').parse(chave) : null
        dono = (email && db.get<{ id: number }>('SELECT id FROM cliente WHERE email = ?', email)) || { id: db.run('INSERT INTO cliente (nome, email, criado_em) VALUES (?,?,?)', m.nome, email, agora()).id }
        db.run('INSERT INTO identidade (canal, externo, cliente_id) VALUES (?,?,?)', m.canal, chave, dono.id)
      }
      return receber(db, { clienteId: dono.id, canal: m.canal, texto: m.texto, assunto: m.assunto, externoId: m.externoId }, agora())
    })
    return c.json(saida, saida.duplicada ? 200 : 201)
  })

  r.post('/conversas/:id/cliente', async (c) => {
    const { texto } = await corpo(c, z.object({ texto: longo }))
    const v = acharConversa(db, param(c))
    if (texto.length > CANAIS[v.canal].limite) throw new ErroDeRegra(`${CANAIS[v.canal].nome} aceita até ${CANAIS[v.canal].limite} caracteres`)
    return c.json(receber(db, { clienteId: v.cliente_id, canal: v.canal, texto }, agora()), 201)
  })
  r.post('/conversas/:id/simulador', async (c) => {
    const { ligado } = await corpo(c, z.object({ ligado: z.boolean() }))
    const v = acharConversa(db, param(c))
    db.tx(() => {
      db.run('UPDATE conversa SET simular = ? WHERE id = ?', ligado ? 1 : 0, v.id)
      if (!ligado) db.run('DELETE FROM agenda WHERE conversa_id = ?', v.id)
    })
    return c.json({ ok: true })
  })
  /** Um contato inventado, de um cliente sem conversa em aberto. */
  r.post('/simular', (c) => {
    const n = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM conversa')!.n
    const m = NOVOS_CONTATOS[n % NOVOS_CONTATOS.length]!
    const livres = db.all<{ id: number }>("SELECT id FROM cliente WHERE id NOT IN (SELECT cliente_id FROM conversa WHERE status <> 'resolvida') AND id NOT IN (SELECT cliente_id FROM conversa WHERE canal = ? AND mudou_em > ?) ORDER BY id", m.canal, agora() - lerConfig(db).reabrirDias * 86_400_000)
    if (!livres.length) throw new ErroDeRegra('Todos os clientes já têm conversa', 409)
    return c.json(receber(db, { clienteId: livres[(n * 7) % livres.length]!.id, canal: m.canal, assunto: m.assunto, texto: m.texto }, agora()), 201)
  })
  r.post('/batida', (c) => c.json(bater(db, agora())))
  return r
}

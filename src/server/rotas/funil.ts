import { Hono } from 'hono'
import { z } from 'zod'
import { encaixar, parado, resumir, type Cartao, type Etapa } from '../../core/funil.ts'
import type { Ctx } from '../app.ts'
import { corpo, curto, id, param } from '../entrada.ts'
import { ErroDeRegra } from '../erros.ts'

export interface Negocio extends Cartao { titulo: string; clienteId: number; cliente: string; pessoaId: number | null; conversaId: number | null; motivo: string | null; fechadoEm: number | null; parado: boolean }
export interface Quadro { etapas: Etapa[]; negocios: Negocio[]; resumo: ReturnType<typeof resumir> }

export function rotasFunil({ db, agora }: Ctx) {
  const r = new Hono()
  const lerEtapas = () => db.all<Etapa>('SELECT id, nome, chance, parado_dias AS paradoDias FROM etapa ORDER BY id')
  const achar = (n: number) => {
    const v = db.get<{ id: number; etapa_id: number; status: string }>('SELECT id, etapa_id, status FROM negocio WHERE id = ?', n)
    if (!v) throw new ErroDeRegra('Negócio não encontrado', 404)
    return v
  }
  const abertosNa = (etapa: number) => db.all<{ id: number }>("SELECT id FROM negocio WHERE etapa_id = ? AND status = 'aberto' ORDER BY posicao, id", etapa).map((l) => l.id)
  const gravarOrdem = (ids: number[]) => ids.forEach((n, i) => db.run('UPDATE negocio SET posicao = ? WHERE id = ?', i, n))
  const existeEtapa = (e: number) => { if (!db.get('SELECT 1 FROM etapa WHERE id = ?', e)) throw new ErroDeRegra('Etapa não encontrada', 404) }

  r.get('/funil', (c) => {
    const t = agora()
    const etapas = lerEtapas()
    const linhas = db.all<Omit<Negocio, 'parado'>>(`SELECT n.id, n.titulo, n.valor, n.status, n.motivo, n.etapa_id AS etapaId, n.cliente_id AS clienteId, k.nome AS cliente, n.pessoa_id AS pessoaId,
      n.conversa_id AS conversaId, n.movido_em AS movidoEm, n.fechado_em AS fechadoEm FROM negocio n JOIN cliente k ON k.id = n.cliente_id ORDER BY n.posicao, n.id`)
    const negocios = linhas.map((n) => ({ ...n, parado: parado(n, etapas.find((e) => e.id === n.etapaId)!, t) }))
    return c.json({ etapas, negocios, resumo: resumir(negocios, etapas) } satisfies Quadro)
  })
  r.post('/negocios', async (c) => {
    const n = await corpo(c, z.object({ clienteId: id, conversaId: id.nullable().default(null), pessoaId: id.nullable(), titulo: curto, valor: z.number().int().min(0).max(1e10), etapaId: id }))
    const novo = db.tx(() => {
      existeEtapa(n.etapaId)
      if (!db.get('SELECT 1 FROM cliente WHERE id = ?', n.clienteId)) throw new ErroDeRegra('Cliente não encontrado', 404)
      if (n.conversaId && !db.get('SELECT 1 FROM conversa WHERE id = ? AND cliente_id = ?', n.conversaId, n.clienteId)) throw new ErroDeRegra('A conversa é de outro cliente')
      if (n.pessoaId && !db.get('SELECT 1 FROM pessoa WHERE id = ?', n.pessoaId)) throw new ErroDeRegra('Pessoa não encontrada', 404)
      const { id: criado } = db.run('INSERT INTO negocio (cliente_id, conversa_id, pessoa_id, titulo, valor, etapa_id, posicao, criado_em, movido_em) VALUES (?,?,?,?,?,?,0,?,?)', n.clienteId, n.conversaId, n.pessoaId, n.titulo, n.valor, n.etapaId, agora(), agora())
      gravarOrdem(encaixar(abertosNa(n.etapaId), criado, 0))
      return criado
    })
    return c.json({ id: novo }, 201)
  })
  r.patch('/negocios/:id', async (c) => {
    const n = await corpo(c, z.object({ titulo: curto, valor: z.number().int().min(0).max(1e10), pessoaId: id.nullable() }))
    if (n.pessoaId && !db.get('SELECT 1 FROM pessoa WHERE id = ?', n.pessoaId)) throw new ErroDeRegra('Pessoa não encontrada', 404)
    db.run('UPDATE negocio SET titulo = ?, valor = ?, pessoa_id = ? WHERE id = ?', n.titulo, n.valor, n.pessoaId, achar(param(c)).id)
    return c.json({ ok: true })
  })
  r.post('/negocios/:id/mover', async (c) => {
    const { etapaId, indice } = await corpo(c, z.object({ etapaId: id, indice: z.number().int().min(0) }))
    db.tx(() => {
      const n = achar(param(c))
      existeEtapa(etapaId)
      if (n.status !== 'aberto') throw new ErroDeRegra('Reabra o negócio antes', 409)
      const ordem = encaixar(abertosNa(etapaId), n.id, indice)
      // Reordenar dentro da etapa não zera o tempo parado.
      if (n.etapa_id !== etapaId) db.run('UPDATE negocio SET etapa_id = ?, movido_em = ? WHERE id = ?', etapaId, agora(), n.id)
      gravarOrdem(ordem)
    })
    return c.json({ ok: true })
  })
  r.post('/negocios/:id/fechar', async (c) => {
    const f = await corpo(c, z.discriminatedUnion('resultado', [z.object({ resultado: z.literal('ganho') }), z.object({ resultado: z.literal('perdido'), motivo: curto })]))
    db.tx(() => {
      const n = achar(param(c))
      if (n.status !== 'aberto') throw new ErroDeRegra('Negócio já fechado', 409)
      db.run('UPDATE negocio SET status = ?, motivo = ?, fechado_em = ? WHERE id = ?', f.resultado, f.resultado === 'perdido' ? f.motivo : null, agora(), n.id)
    })
    return c.json({ ok: true })
  })
  r.post('/negocios/:id/reabrir', (c) => {
    db.tx(() => {
      const n = achar(param(c))
      if (n.status === 'aberto') throw new ErroDeRegra('Negócio já está aberto', 409)
      db.run("UPDATE negocio SET status = 'aberto', motivo = NULL, fechado_em = NULL, movido_em = ? WHERE id = ?", agora(), n.id)
      gravarOrdem(encaixar(abertosNa(n.etapa_id), n.id, 0))
    })
    return c.json({ ok: true })
  })
  return r
}

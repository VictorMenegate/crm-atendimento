import { Hono } from 'hono'
import { z } from 'zod'
import { mediana, percentil } from '../../core/estatistica.ts'
import { MIN } from '../../core/expediente.ts'
import type { Ctx } from '../app.ts'
import { lerConfig } from '../config.ts'
import { slaDasConversas, type Conversa } from '../conversas.ts'

export interface Medida { n: number; mediana: number | null; p90: number | null; noPrazo: number | null }
export interface Desempenho {
  geral: Medida; recebidas: number; resolvidas: number
  pessoas: (Medida & { pessoaId: number; nome: string; resolvidas: number })[]
  canais: (Medida & { canal: string })[]
  dias: { dia: string; recebidas: number; mediana: number | null }[]
}

export function rotasDesempenho({ db, agora }: Ctx) {
  const r = new Hono()
  r.get('/desempenho', (c) => {
    const dias = z.coerce.number().int().min(1).max(365).parse(c.req.query('dias') ?? 30)
    const t = agora()
    const desde = t - dias * 86_400_000
    const cfg = lerConfig(db)
    const conversas = db.all<Conversa>('SELECT * FROM conversa WHERE mudou_em >= ?', desde)
    const slas = slaDasConversas(db, cfg, conversas, t)
    const respostas = conversas.flatMap((v) => slas.get(v.id)!.respostas.filter((x) => x.em >= desde)
      .map((x) => ({ ...x, canal: v.canal, noPrazo: x.util <= cfg.metas[v.prioridade].respostaMin * MIN })))
    const medir = (l: typeof respostas): Medida => {
      const v = l.map((x) => x.util)
      return { n: v.length, mediana: mediana(v), p90: percentil(v, 90), noPrazo: l.length ? l.filter((x) => x.noPrazo).length / l.length : null }
    }
    const fechadas = db.all<{ pessoaId: number | null; n: number }>(`SELECT c.pessoa_id AS pessoaId, COUNT(*) AS n FROM conversa c
      WHERE c.status = 'resolvida' AND (SELECT MAX(em) FROM linha l WHERE l.conversa_id = c.id AND l.tipo = 'resolvida') >= ? GROUP BY c.pessoa_id`, desde)
    const diaDe = (em: number) => new Date(em + cfg.expediente.fusoMin * MIN).toISOString().slice(0, 10)
    const chegou = conversas.filter((v) => v.criada_em >= desde)
    const saida: Desempenho = {
      geral: medir(respostas), recebidas: chegou.length, resolvidas: fechadas.reduce((s, f) => s + f.n, 0),
      pessoas: db.all<{ id: number; nome: string }>('SELECT id, nome FROM pessoa ORDER BY id').map((p) => ({
        pessoaId: p.id, nome: p.nome, ...medir(respostas.filter((x) => x.pessoaId === p.id)), resolvidas: fechadas.find((f) => f.pessoaId === p.id)?.n ?? 0,
      })),
      canais: ['chat', 'email', 'mercadao'].map((canal) => ({ canal, ...medir(respostas.filter((x) => x.canal === canal)) })),
      dias: Array.from({ length: dias }, (_, i) => diaDe(t - (dias - 1 - i) * 86_400_000)).map((dia) => ({
        dia, recebidas: chegou.filter((v) => diaDe(v.criada_em) === dia).length, mediana: mediana(respostas.filter((x) => diaDe(x.em) === dia).map((x) => x.util)),
      })),
    }
    return c.json(saida)
  })
  return r
}

import { Hono } from 'hono'
import { z } from 'zod'
import { aberto, problemaNoExpediente, proximaAbertura } from '../../core/expediente.ts'
import { PRIORIDADES } from '../../core/sla.ts'
import type { Ctx } from '../app.ts'
import { gravarConfig, lerConfig, type Config } from '../config.ts'
import { corpo, curto, id, longo, param } from '../entrada.ts'
import { ErroDeRegra } from '../erros.ts'

export interface Pessoa { id: number; nome: string; disponivel: number; capacidade: number; carga: number; filas: number[] }
export interface Base {
  config: Config; aberto: boolean; abreEm: number | null; pessoas: Pessoa[]; filas: { id: number; nome: string; automatica: number }[]
  etiquetas: { id: number; nome: string; cor: string }[]; respostas: { id: number; atalho: string; titulo: string; texto: string }[]; etapas: { id: number; nome: string }[]; categorias: string[]
}

const minutos = z.number().int().min(1).max(100_000)
const meta = z.object({ respostaMin: minutos, resolucaoMin: minutos }).refine((m) => m.respostaMin <= m.resolucaoMin, 'A resposta precisa vencer antes da resolução')
const config = z.object({
  expediente: z.object({
    fusoMin: z.number().int().min(-720).max(840), semana: z.array(z.array(z.object({ de: z.number().int(), ate: z.number().int() })).max(4)).length(7),
    feriados: z.array(z.iso.date('Data inválida')).max(60).transform((f) => [...new Set(f)].sort()),
  }),
  metas: z.object({ baixa: meta, normal: meta, alta: meta, urgente: meta }),
  reabrirDias: z.number().int().min(0).max(90),
})
const pronta = z.object({ atalho: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,20}$/, 'Atalho: letras, números e hífen'), titulo: curto, texto: longo })

export function rotasAjustes({ db, agora }: Ctx) {
  const r = new Hono()
  r.get('/base', (c) => {
    const cfg = lerConfig(db)
    const t = agora()
    return c.json({
      config: cfg, aberto: aberto(cfg.expediente, t), abreEm: proximaAbertura(cfg.expediente, t),
      pessoas: db.all<Omit<Pessoa, 'filas'>>("SELECT id, nome, disponivel, capacidade, (SELECT COUNT(*) FROM conversa c WHERE c.pessoa_id = p.id AND c.status = 'aberta') AS carga FROM pessoa p ORDER BY id")
        .map((p) => ({ ...p, filas: db.all<{ f: number }>('SELECT fila_id AS f FROM fila_pessoa WHERE pessoa_id = ? ORDER BY fila_id', p.id).map((f) => f.f) })),
      filas: db.all('SELECT * FROM fila ORDER BY id'), etiquetas: db.all('SELECT * FROM etiqueta ORDER BY nome'), respostas: db.all('SELECT * FROM resposta_pronta ORDER BY atalho'),
      etapas: db.all('SELECT id, nome FROM etapa ORDER BY id'), categorias: db.all<{ c: string }>('SELECT DISTINCT categoria AS c FROM pedido ORDER BY 1').map((l) => l.c),
    } satisfies Base)
  })
  r.put('/config', async (c) => {
    const v = await corpo(c, config)
    const problema = problemaNoExpediente(v.expediente)
    if (problema) throw new ErroDeRegra(problema)
    for (let i = 1; i < PRIORIDADES.length; i++) {
      if (v.metas[PRIORIDADES[i - 1]!].respostaMin > v.metas[PRIORIDADES[i]!].respostaMin) throw new ErroDeRegra('Prioridade maior não pode ter meta de resposta mais folgada')
    }
    db.tx(() => gravarConfig(db, v))
    return c.json({ ok: true })
  })
  r.patch('/pessoas/:id', async (c) => {
    const p = await corpo(c, z.object({ disponivel: z.boolean(), capacidade: z.number().int().min(0).max(50), filas: z.array(id) }))
    db.tx(() => {
      const n = param(c)
      if (!db.run('UPDATE pessoa SET disponivel = ?, capacidade = ? WHERE id = ?', p.disponivel ? 1 : 0, p.capacidade, n).mudou) throw new ErroDeRegra('Pessoa não encontrada', 404)
      db.run('DELETE FROM fila_pessoa WHERE pessoa_id = ?', n)
      for (const f of new Set(p.filas)) {
        if (!db.get('SELECT 1 FROM fila WHERE id = ?', f)) throw new ErroDeRegra('Fila não encontrada', 404)
        db.run('INSERT INTO fila_pessoa (fila_id, pessoa_id) VALUES (?,?)', f, n)
      }
    })
    return c.json({ ok: true })
  })
  r.patch('/filas/:id', async (c) => {
    const { automatica } = await corpo(c, z.object({ automatica: z.boolean() }))
    if (!db.run('UPDATE fila SET automatica = ? WHERE id = ?', automatica ? 1 : 0, param(c)).mudou) throw new ErroDeRegra('Fila não encontrada', 404)
    return c.json({ ok: true })
  })
  r.post('/etiquetas', async (c) => {
    const e = await corpo(c, z.object({ nome: curto.max(24), cor: z.string().regex(/^#[0-9a-f]{6}$/i) }))
    if (db.get('SELECT 1 FROM etiqueta WHERE nome = ?', e.nome)) throw new ErroDeRegra('Já existe uma etiqueta com esse nome', 409)
    return c.json({ id: db.run('INSERT INTO etiqueta (nome, cor) VALUES (?,?)', e.nome, e.cor).id }, 201)
  })
  r.delete('/etiquetas/:id', (c) => {
    const n = param(c)
    type D = { gatilho: { tipo: string; valor?: string }; condicoes: { campo: string; valor: string }[]; acoes: { tipo: string; valor: string }[] }
    const usa = db.all<{ nome: string; definicao: string }>('SELECT nome, definicao FROM regra').find(({ definicao }) => {
      const d = JSON.parse(definicao) as D
      return [{ tipo: d.gatilho.tipo, valor: d.gatilho.valor }, ...d.condicoes.map((x) => ({ tipo: x.campo, valor: x.valor })), ...d.acoes].some((x) => /etiqueta|etiquetar/.test(x.tipo) && x.valor === String(n))
    })
    if (usa) throw new ErroDeRegra(`Em uso pela automação “${usa.nome}”`, 409)
    if (!db.run('DELETE FROM etiqueta WHERE id = ?', n).mudou) throw new ErroDeRegra('Etiqueta não encontrada', 404)
    return c.json({ ok: true })
  })
  const atalhoLivre = (atalho: string, exceto = 0) => { if (db.get('SELECT 1 FROM resposta_pronta WHERE atalho = ? AND id <> ?', atalho, exceto)) throw new ErroDeRegra('Atalho já em uso', 409) }
  r.post('/respostas', async (c) => {
    const p = await corpo(c, pronta)
    atalhoLivre(p.atalho)
    return c.json({ id: db.run('INSERT INTO resposta_pronta (atalho, titulo, texto) VALUES (?,?,?)', p.atalho, p.titulo, p.texto).id }, 201)
  })
  r.put('/respostas/:id', async (c) => {
    const p = await corpo(c, pronta)
    atalhoLivre(p.atalho, param(c))
    if (!db.run('UPDATE resposta_pronta SET atalho = ?, titulo = ?, texto = ? WHERE id = ?', p.atalho, p.titulo, p.texto, param(c)).mudou) throw new ErroDeRegra('Resposta não encontrada', 404)
    return c.json({ ok: true })
  })
  r.delete('/respostas/:id', (c) => {
    if (!db.run('DELETE FROM resposta_pronta WHERE id = ?', param(c)).mudou) throw new ErroDeRegra('Resposta não encontrada', 404)
    return c.json({ ok: true })
  })
  return r
}

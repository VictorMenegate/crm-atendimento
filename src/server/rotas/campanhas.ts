import { Hono } from 'hono'
import { z } from 'zod'
import { montarPublico, type Contato, type Filtro, type Motivo } from '../../core/segmento.ts'
import { preencher, primeiroNome } from '../../core/texto.ts'
import type { Ctx } from '../app.ts'
import { lerConfig } from '../config.ts'
import type { Db } from '../db.ts'
import { canal, corpo, curto, param } from '../entrada.ts'
import { ErroDeRegra } from '../erros.ts'

export type Exclusoes = Partial<Record<Motivo, number>>
export interface Campanha { id: number; nome: string; texto: string; filtro: Filtro; criadaEm: number; enviadaEm: number | null; enviados: number; respostas: number; saidas: number; exclusoes: Exclusoes }
export interface Previa { recebem: { id: number; nome: string }[]; exclusoes: Exclusoes; exemplo: string | null }

export const RODAPE = 'Responda SAIR para não receber mais.'
const dias = z.number().int().min(1).max(3650)
const filtro = z.object({ canal: canal.optional(), uf: z.string().regex(/^[A-Z]{2}$/).optional(), categoria: curto.optional(), gastoMin: z.number().int().min(1).optional(), semComprarHa: dias.optional(), comprouEm: dias.optional() })
const campanha = z.object({ nome: curto, texto: z.string().trim().min(1, 'Preencha').max(2000), filtro })

function lerContatos(db: Db): Contato[] {
  const compras = new Map<number, Contato['compras']>()
  for (const { cliente_id, ...p } of db.all<Contato['compras'][number] & { cliente_id: number }>('SELECT cliente_id, em, total, canal, categoria FROM pedido')) {
    compras.set(cliente_id, [...(compras.get(cliente_id) ?? []), p])
  }
  return db.all<Omit<Contato, 'compras' | 'conversaAberta'> & { abertas: number }>(`SELECT k.id, k.email, k.uf, k.saiu_em AS saiuEm,
    (SELECT COUNT(*) FROM conversa c WHERE c.cliente_id = k.id AND c.status <> 'resolvida') AS abertas, (SELECT MAX(em) FROM campanha_envio e WHERE e.cliente_id = k.id) AS ultimaCampanhaEm FROM cliente k ORDER BY k.id`)
    .map(({ abertas, ...c }) => ({ ...c, conversaAberta: abertas > 0, compras: compras.get(c.id) ?? [] }))
}
const contar = (fora: { motivo: Motivo }[]) => fora.reduce<Exclusoes>((s, f) => ({ ...s, [f.motivo]: (s[f.motivo] ?? 0) + 1 }), {})

export function rotasCampanhas({ db, agora }: Ctx) {
  const r = new Hono()
  const montar = (texto: string, nome: string) => preencher(texto, { cliente: primeiroNome(nome), loja: lerConfig(db).loja })
  const conferirTexto = (texto: string) => {
    const { faltam } = montar(texto, 'Cliente')
    if (faltam.length) throw new ErroDeRegra(`Variável desconhecida: ${faltam.join(', ')}`)
  }
  const rascunho = (n: number) => {
    const c = db.get<{ nome: string; texto: string; filtro: string; enviada_em: number | null }>('SELECT * FROM campanha WHERE id = ?', n)
    if (!c) throw new ErroDeRegra('Campanha não encontrada', 404)
    if (c.enviada_em !== null) throw new ErroDeRegra('Campanha já enviada', 409)
    return c
  }
  r.get('/campanhas', (c) => c.json(db.all<Omit<Campanha, 'filtro' | 'exclusoes'> & { filtro: string; exclusoes: string }>(`SELECT a.id, a.nome, a.texto, a.filtro, a.criada_em AS criadaEm, a.enviada_em AS enviadaEm, a.exclusoes,
    COUNT(e.cliente_id) AS enviados, COUNT(e.respondeu_em) AS respostas, COUNT(e.saiu_em) AS saidas FROM campanha a LEFT JOIN campanha_envio e ON e.campanha_id = a.id GROUP BY a.id ORDER BY a.enviada_em IS NOT NULL, a.enviada_em DESC, a.id DESC`)
    .map((a): Campanha => ({ ...a, filtro: JSON.parse(a.filtro) as Filtro, exclusoes: JSON.parse(a.exclusoes) as Exclusoes }))))
  r.post('/campanhas/previa', async (c) => {
    const p = await corpo(c, z.object({ texto: z.string().max(2000), filtro }))
    const { recebem, fora } = montarPublico(lerContatos(db), p.filtro, agora())
    const nomes = new Map(db.all<{ id: number; nome: string }>('SELECT id, nome FROM cliente').map((k) => [k.id, k.nome]))
    const lista = recebem.map((n) => ({ id: n, nome: nomes.get(n)! }))
    return c.json({ recebem: lista, exclusoes: contar(fora), exemplo: p.texto.trim() ? `${montar(p.texto, lista[0]?.nome ?? 'Cliente').texto}\n\n${RODAPE}` : null } satisfies Previa)
  })
  r.post('/campanhas', async (c) => {
    const a = await corpo(c, campanha)
    conferirTexto(a.texto)
    return c.json({ id: db.run('INSERT INTO campanha (nome, texto, filtro, criada_em) VALUES (?,?,?,?)', a.nome, a.texto, JSON.stringify(a.filtro), agora()).id }, 201)
  })
  r.put('/campanhas/:id', async (c) => {
    const a = await corpo(c, campanha)
    rascunho(param(c)); conferirTexto(a.texto)
    db.run('UPDATE campanha SET nome = ?, texto = ?, filtro = ? WHERE id = ?', a.nome, a.texto, JSON.stringify(a.filtro), param(c))
    return c.json({ ok: true })
  })
  r.delete('/campanhas/:id', (c) => { rascunho(param(c)); db.run('DELETE FROM campanha WHERE id = ?', param(c)); return c.json({ ok: true }) })
  r.post('/campanhas/:id/enviar', async (c) => {
    const { esperados } = await corpo(c, z.object({ esperados: z.number().int().min(1) }))
    const quantos = db.tx(() => {
      const n = param(c)
      const a = rascunho(n)
      conferirTexto(a.texto)
      // O público é refeito agora: quem saiu depois da prévia não recebe.
      const { recebem, fora } = montarPublico(lerContatos(db), JSON.parse(a.filtro) as Filtro, agora())
      if (!recebem.length) throw new ErroDeRegra('Ninguém nesse público', 409)
      if (recebem.length > esperados) throw new ErroDeRegra(`O público cresceu de ${esperados} para ${recebem.length}. Confira de novo`, 409)
      for (const k of recebem) {
        db.run('INSERT INTO campanha_envio (campanha_id, cliente_id, em) VALUES (?,?,?)', n, k, agora())
        const sorte = (k * 37 + n * 11) % 10
        const fala = sorte === 0 ? 'SAIR' : sorte <= 2 ? 'Oi! Tenho interesse. Vocês entregam no meu endereço?' : null
        if (fala) db.run('INSERT INTO agenda (em, cliente_id, campanha_id, texto) VALUES (?,?,?,?)', agora() + 8000 + sorte * 9000, k, n, fala)
      }
      db.run('UPDATE campanha SET enviada_em = ?, exclusoes = ? WHERE id = ?', agora(), JSON.stringify(contar(fora)), n)
      return recebem.length
    })
    return c.json({ enviados: quantos })
  })
  return r
}

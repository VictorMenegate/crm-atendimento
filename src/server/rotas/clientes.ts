import { Hono } from 'hono'
import { z } from 'zod'
import type { CanalId } from '../../core/canais.ts'
import { mediana } from '../../core/estatistica.ts'
import type { Ctx } from '../app.ts'
import { lerConfig } from '../config.ts'
import { slaDasConversas, type Conversa } from '../conversas.ts'
import { corpo, curto, param } from '../entrada.ts'
import { ErroDeRegra } from '../erros.ts'

export interface ClienteNaLista { id: number; nome: string; email: string | null; cidade: string; uf: string; saiuEm: number | null; pedidos: number; gasto: number; ultimaCompra: number | null; abertas: number }
export interface Marcacao { em: number; tipo: 'conversa' | 'pedido' | 'campanha' | 'negocio' | 'cadastro' | 'saida'; titulo: string; detalhe: string; canal?: CanalId; conversaId?: number }
export interface Ficha {
  cliente: ClienteNaLista & { telefone: string | null; criadoEm: number }
  identidades: { canal: CanalId; externo: string }[]
  respostaMediana: number | null
  marcos: Marcacao[]
}

const LISTA = `SELECT k.id, k.nome, k.email, k.telefone, k.cidade, k.uf, k.saiu_em AS saiuEm, k.criado_em AS criadoEm,
  (SELECT COUNT(*) FROM pedido p WHERE p.cliente_id = k.id) AS pedidos, (SELECT COALESCE(SUM(total), 0) FROM pedido p WHERE p.cliente_id = k.id) AS gasto,
  (SELECT MAX(em) FROM pedido p WHERE p.cliente_id = k.id) AS ultimaCompra, (SELECT COUNT(*) FROM conversa c WHERE c.cliente_id = k.id AND c.status <> 'resolvida') AS abertas FROM cliente k`

export function rotasClientes({ db, agora }: Ctx) {
  const r = new Hono()
  r.get('/clientes', (c) => {
    const q = `%${(c.req.query('q') ?? '').trim().slice(0, 80).replace(/[\\%_]/g, '\\$&')}%`
    return c.json(db.all<ClienteNaLista>(`${LISTA} WHERE k.nome LIKE ?1 ESCAPE '\\' OR k.email LIKE ?1 ESCAPE '\\' OR k.cidade LIKE ?1 ESCAPE '\\' ORDER BY gasto DESC, k.nome LIMIT 200`, q))
  })
  r.get('/clientes/:id', (c) => {
    const id = param(c)
    const cliente = db.get<Ficha['cliente']>(`${LISTA} WHERE k.id = ?`, id)
    if (!cliente) throw new ErroDeRegra('Cliente não encontrado', 404)
    const conversas = db.all<Conversa>('SELECT * FROM conversa WHERE cliente_id = ?', id)
    const slas = slaDasConversas(db, lerConfig(db), conversas, agora())
    const marcos: Marcacao[] = [
      { em: cliente.criadoEm, tipo: 'cadastro', titulo: 'Primeiro contato', detalhe: [cliente.cidade, cliente.uf].filter(Boolean).join(', ') },
      ...conversas.map((v): Marcacao => ({ em: v.criada_em, tipo: 'conversa', titulo: v.assunto, detalhe: v.status, canal: v.canal, conversaId: v.id })),
      ...db.all<Marcacao>("SELECT em, 'pedido' AS tipo, numero || ' · ' || item AS titulo, status AS detalhe, canal FROM pedido WHERE cliente_id = ?", id),
      ...db.all<Marcacao>("SELECT e.em, 'campanha' AS tipo, a.nome AS titulo, CASE WHEN e.saiu_em IS NOT NULL THEN 'pediu para sair' WHEN e.respondeu_em IS NOT NULL THEN 'respondeu' ELSE 'recebeu' END AS detalhe FROM campanha_envio e JOIN campanha a ON a.id = e.campanha_id WHERE e.cliente_id = ?", id),
      ...db.all<Marcacao>("SELECT n.criado_em AS em, 'negocio' AS tipo, n.titulo, CASE n.status WHEN 'aberto' THEN e.nome ELSE n.status END AS detalhe FROM negocio n JOIN etapa e ON e.id = n.etapa_id WHERE n.cliente_id = ?", id),
      ...(cliente.saiuEm ? [{ em: cliente.saiuEm, tipo: 'saida' as const, titulo: 'Saiu das campanhas', detalhe: '' }] : []),
    ]
    const ficha: Ficha = {
      cliente, identidades: db.all('SELECT canal, externo FROM identidade WHERE cliente_id = ? ORDER BY canal', id),
      respostaMediana: mediana([...slas.values()].flatMap((s) => s.respostas.map((x) => x.util))), marcos: marcos.sort((a, b) => b.em - a.em),
    }
    return c.json(ficha)
  })
  r.patch('/clientes/:id', async (c) => {
    const id = param(c)
    const v = await corpo(c, z.object({
      nome: curto, email: z.union([z.literal('').transform(() => null), z.email('E-mail inválido').transform((e) => e.toLowerCase())]).nullable(),
      telefone: z.string().trim().max(30).transform((t) => t || null), cidade: z.string().trim().max(80), uf: z.string().trim().toUpperCase().regex(/^([A-Z]{2})?$/, 'Use a sigla'), recebe: z.boolean(),
    }))
    db.tx(() => {
      if (!db.get('SELECT 1 FROM cliente WHERE id = ?', id)) throw new ErroDeRegra('Cliente não encontrado', 404)
      if (v.email && db.get('SELECT 1 FROM cliente WHERE email = ? AND id <> ?', v.email, id)) throw new ErroDeRegra('Outro cliente já usa esse e-mail', 409)
      db.run('UPDATE cliente SET nome = ?, email = ?, telefone = ?, cidade = ?, uf = ?, saiu_em = CASE WHEN ? = 1 THEN NULL ELSE COALESCE(saiu_em, ?) END WHERE id = ?', v.nome, v.email, v.telefone, v.cidade, v.uf, v.recebe ? 1 : 0, agora(), id)
    })
    return c.json({ ok: true })
  })
  return r
}

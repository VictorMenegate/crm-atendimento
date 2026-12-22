import { Hono } from 'hono'
import type { Db } from './db.ts'
import { tratarErros } from './erros.ts'
import { rotasAjustes } from './rotas/ajustes.ts'
import { rotasCaixa } from './rotas/caixa.ts'
import { rotasCampanhas } from './rotas/campanhas.ts'
import { rotasClientes } from './rotas/clientes.ts'
import { rotasDesempenho } from './rotas/desempenho.ts'
import { rotasFunil } from './rotas/funil.ts'
import { rotasRegras } from './rotas/regras.ts'

export interface Ctx { db: Db; agora: () => number }

export function createApp(db: Db, agora: () => number = Date.now) {
  const app = new Hono()
  tratarErros(app)
  const ctx: Ctx = { db, agora }
  for (const rotas of [rotasCaixa, rotasClientes, rotasFunil, rotasRegras, rotasCampanhas, rotasDesempenho, rotasAjustes]) app.route('/api', rotas(ctx))
  return app
}

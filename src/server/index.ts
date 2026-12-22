import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { createApp } from './app.ts'
import { abrirNode } from './db-node.ts'
import { criarTabelas, semear } from './schema.ts'

const db = abrirNode(process.env.DB_PATH ?? 'app.db')
criarTabelas(db)
semear(db)

const app = createApp(db)
const raiz = new Hono()
raiz.route('/', app)
raiz.use('/*', serveStatic({ root: './dist' }))

const port = Number(process.env.PORT ?? 3000)
const hostname = process.env.HOST ?? (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1')
serve({ fetch: raiz.fetch, port, hostname }, () => console.log(`Pronto em http://localhost:${port}`))
// Prazos e clientes simulados andam mesmo sem nenhuma aba aberta.
setInterval(() => void app.request('/api/batida', { method: 'POST' }), 5000)

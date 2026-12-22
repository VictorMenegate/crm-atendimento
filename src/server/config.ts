import type { CanalId } from '../core/canais.ts'
import type { Expediente } from '../core/expediente.ts'
import type { Metas } from '../core/sla.ts'
import type { Db } from './db.ts'

export interface Config { loja: string; expediente: Expediente; metas: Metas; reabrirDias: number; filaDoCanal: Record<CanalId, number> }
export function lerConfig(db: Db): Config {
  return Object.fromEntries(db.all<{ chave: string; valor: string }>('SELECT chave, valor FROM config').map((l) => [l.chave, JSON.parse(l.valor)])) as Config
}
export function gravarConfig(db: Db, c: Partial<Config>) {
  for (const [k, v] of Object.entries(c)) {
    if (v !== undefined) db.run('INSERT INTO config (chave, valor) VALUES (?, ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor', k, JSON.stringify(v))
  }
}

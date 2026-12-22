import type { Context } from 'hono'
import { z } from 'zod'

export const id = z.number().int().positive()
export const canal = z.enum(['chat', 'email', 'mercadao'])
export const prioridade = z.enum(['baixa', 'normal', 'alta', 'urgente'])
export const status = z.enum(['aberta', 'aguardando', 'resolvida'])
export const curto = z.string().trim().min(1, 'Preencha').max(120)
export const longo = z.string().trim().min(1, 'Preencha').max(5000)

export const corpo = async <T extends z.ZodType>(c: Context, esquema: T): Promise<z.output<T>> => esquema.parse(await c.req.json())
export const param = (c: Context, nome = 'id') => z.coerce.number().int().positive().parse(c.req.param(nome))

export type CanalId = 'chat' | 'email' | 'mercadao'
export interface Canal { id: CanalId; nome: string; limite: number; vetaContato: boolean }
export const CANAIS: Record<CanalId, Canal> = {
  chat: { id: 'chat', nome: 'Chat', limite: 1000, vetaContato: false },
  email: { id: 'email', nome: 'E-mail', limite: 5000, vetaContato: false },
  mercadao: { id: 'mercadao', nome: 'Mercadão', limite: 350, vetaContato: true },
}

const CONTATO = [
  /[\w.+-]+\s*@\s*[\w-]+(\.[\w-]+)+/,
  /\b(https?:\/\/|www\.)\S+/i,
  // Telefone com DDD ou celular; número de pedido e CEP ficam de fora.
  /(\(\d{2}\)\s*\d{4,5}[-\s]?\d{4})|(\b\d{2}\s+9?\d{4}[-\s]\d{4}\b)|(\b9\d{4}[-\s]?\d{4}\b)|(\b\d{2}9\d{8}\b)/,
]

/** Por que o canal recusaria a mensagem, ou null. */
export function vetoDoCanal(canal: Canal, texto: string): string | null {
  if (!texto.trim()) return 'Escreva a mensagem'
  if (texto.length > canal.limite) return `${canal.nome} aceita até ${canal.limite} caracteres`
  if (canal.vetaContato && CONTATO.some((r) => r.test(texto))) return `${canal.nome} não aceita telefone, e-mail ou link`
  return null
}

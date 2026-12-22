/** Minúsculas, sem acento e com espaço simples. */
export const normalizar = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()

const palavras = (t: string) => normalizar(t).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/**
 * Procura termos separados por vírgula como palavras inteiras; `troc*` casa pelo começo.
 * Palavra inteira evita que "sol" dispare em "solicitação".
 */
export function contemTermo(texto: string, termos: string): boolean {
  const alvo = ` ${palavras(texto)} `
  return termos.split(',').some((bruto) => {
    const t = palavras(bruto)
    return t !== '' && alvo.includes(` ${t}${bruto.trim().endsWith('*') ? '' : ' '}`)
  })
}

/** Só vale como saída a mensagem que é apenas o pedido, para "quero parar de regar" não descadastrar ninguém. */
export const pediuParaSair = (texto: string) =>
  /^(por favor )?(sair|parar|pare|descadastrar|cancelar inscricao|remover|nao quero (mais )?receber( mais)?( mensagens| emails)?)( por favor)?$/.test(palavras(texto))

export type Variaveis = Record<string, string | null | undefined>
/**
 * Troca {{chave}} e {{chave|reserva}}. O que falta fica no texto e volta em `faltam`.
 * Passada única: valor que contenha chaves não é expandido de novo.
 */
export function preencher(modelo: string, valores: Variaveis): { texto: string; faltam: string[] } {
  const faltam = new Set<string>()
  const texto = modelo.replace(/\{\{([^{}|]+)(?:\|([^{}]*))?\}\}/g, (tudo, chave: string, reserva?: string) => {
    const k = chave.trim()
    const v = Object.hasOwn(valores, k) ? valores[k] : undefined
    if (v) return v
    if (reserva !== undefined) return reserva.trim()
    faltam.add(k)
    return tudo
  })
  return { texto, faltam: [...faltam] }
}
export const primeiroNome = (nome: string) => nome.trim().split(/\s+/)[0] ?? ''
export const saudacao = (hora: number) => (hora < 5 || hora >= 18 ? 'Boa noite' : hora < 12 ? 'Bom dia' : 'Boa tarde')

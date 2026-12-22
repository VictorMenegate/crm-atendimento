import { normalizar } from './texto.ts'

export interface Fala { texto: string; atraso: number }
const ROTEIRO: [RegExp, string[]][] = [
  [/foto|imagem/, ['Acabei de tirar: as folhas de baixo estão amareladas e a terra está úmida.', 'Tirei agora. O vaso chegou com uma trinca na borda.']],
  [/numero do pedido|qual (e )?o pedido|codigo do pedido/, ['É o {pedido}.', 'Aqui aparece {pedido}.']],
  [/\bcep\b|endereco/, ['O CEP é 01000-000.', 'Mesmo endereço do cadastro, por favor.']],
  [/reenvi|\btroca|devol|estorn|reembols/, ['Prefiro a troca, se der.', 'Pode ser assim. Quando chega?']],
  [/orcamento|desconto|valor|preco|r\$/, ['Gostei. Consegue segurar esse valor até sexta?', 'Fechado, pode mandar o link do pedido.']],
  [/rega|\bluz\b|\bsol\b|adubo|substrato/, ['Ah, então eu estava regando demais. Vou ajustar.', 'Entendi, vou mudar de lugar.']],
  [/prazo|entrega|rastre|chega|transport/, ['Certo, fico no aguardo.', 'Tranquilo, amanhã tem gente em casa.']],
  [/mais alguma|posso ajudar em algo|a disposicao/, ['Era só isso, valeu!', 'Não, tudo certo. Até mais!']],
  [/\?/, ['Sim, isso mesmo.', 'Pode ser.']],
]
export const FALAS_POR_CONVERSA = 5

/**
 * O que o cliente fictício diz depois de uma resposta da equipe. Determinístico: mesma conversa, mesma fala.
 * Null encerra: passou do limite de falas ou já se despediu.
 */
export function falaDoCliente(p: { conversaId: number; vez: number; resposta: string; ultimaFala: string; pedido: string | null }): Fala | null {
  if (p.vez >= FALAS_POR_CONVERSA || /valeu|ate mais|obrigad[oa]!?$/.test(normalizar(p.ultimaFala))) return null
  const alvo = normalizar(p.resposta)
  const falas = ROTEIRO.find(([r, f]) => r.test(alvo) && (p.pedido || !f[0]!.includes('{pedido}')))?.[1] ?? ['Certo, obrigado!', 'Perfeito, valeu!']
  const n = p.conversaId * 31 + p.vez * 7
  return { texto: falas[n % falas.length]!.replace('{pedido}', p.pedido ?? ''), atraso: 5000 + (n % 6) * 1000 }
}

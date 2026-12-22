export interface Atendente { id: number; disponivel: boolean; capacidade: number; carga: number; ultimaEm: number | null }

/** Menor ocupação proporcional à capacidade; no empate, quem recebeu há mais tempo. Null se ninguém pode. */
export function escolher(equipe: Atendente[], exceto?: number | null): number | null {
  const aptos = equipe.filter((a) => a.disponivel && a.carga < a.capacidade && a.id !== exceto)
  aptos.sort((a, b) =>
    // Multiplicação cruzada: compara frações sem ponto flutuante.
    a.carga * b.capacidade - b.carga * a.capacidade || (a.ultimaEm ?? 0) - (b.ultimaEm ?? 0) || a.id - b.id)
  return aptos[0]?.id ?? null
}

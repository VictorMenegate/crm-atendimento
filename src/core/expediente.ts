/** Tempo útil: quanto expediente existe entre dois instantes, e em que instante um prazo vence. */
export const MIN = 60_000
const DIA = 1440 * MIN
/** Limite de busca: um calendário quase todo fechado não pode prender o laço. */
const MAX_DIAS = 1100

export interface Faixa { de: number; ate: number }
export interface Expediente {
  /** Deslocamento fixo em relação ao UTC, em minutos (São Paulo: -180). */
  fusoMin: number
  /** Domingo a sábado; cada dia tem zero ou mais faixas, em minutos desde a meia-noite. */
  semana: Faixa[][]
  /** Datas locais AAAA-MM-DD sem expediente. */
  feriados: string[]
}
interface Janela { de: number; ate: number }

const diaLocal = (e: Expediente, t: number) => Math.floor((t + e.fusoMin * MIN) / DIA)

function janelasDoDia(e: Expediente, dia: number): Janela[] {
  if (e.feriados.includes(new Date(dia * DIA).toISOString().slice(0, 10))) return []
  const zero = dia * DIA - e.fusoMin * MIN
  // 1º de janeiro de 1970 foi quinta-feira.
  return (e.semana[(((dia + 4) % 7) + 7) % 7] ?? []).map((f) => ({ de: zero + f.de * MIN, ate: zero + f.ate * MIN }))
}

export function uteisEntre(e: Expediente, a: number, b: number): number {
  let soma = 0
  for (let d = diaLocal(e, a); d <= diaLocal(e, b); d++) {
    for (const j of janelasDoDia(e, d)) soma += Math.max(0, Math.min(b, j.ate) - Math.max(a, j.de))
  }
  return soma
}

/** Instante em que se completam `ms` de expediente depois de `t`. Null se o calendário não comporta. */
export function somarUteis(e: Expediente, t: number, ms: number): number | null {
  if (ms <= 0) return t
  let resta = ms
  const inicio = diaLocal(e, t)
  for (let d = inicio; d < inicio + MAX_DIAS; d++) {
    for (const j of janelasDoDia(e, d)) {
      const de = Math.max(t, j.de)
      if (de >= j.ate) continue
      if (resta <= j.ate - de) return de + resta
      resta -= j.ate - de
    }
  }
  return null
}

/** O caminho inverso: o instante mais recente do qual já se passaram `ms` de expediente até `t`. */
export function subtrairUteis(e: Expediente, t: number, ms: number): number | null {
  if (ms <= 0) return t
  let resta = ms
  const inicio = diaLocal(e, t)
  for (let d = inicio; d > inicio - MAX_DIAS; d--) {
    for (const j of janelasDoDia(e, d).reverse()) {
      const ate = Math.min(t, j.ate)
      if (ate <= j.de) continue
      if (resta <= ate - j.de) return ate - resta
      resta -= ate - j.de
    }
  }
  return null
}

export const aberto = (e: Expediente, t: number) => janelasDoDia(e, diaLocal(e, t)).some((j) => t >= j.de && t < j.ate)

/** O próprio instante, se estiver aberto; senão, a próxima abertura. */
export function proximaAbertura(e: Expediente, t: number): number | null {
  if (aberto(e, t)) return t
  const inicio = diaLocal(e, t)
  for (let d = inicio; d < inicio + MAX_DIAS; d++) {
    const j = janelasDoDia(e, d).find((x) => x.de > t)
    if (j) return j.de
  }
  return null
}

export const horaLocal = (e: Expediente, t: number) => new Date(t + e.fusoMin * MIN).getUTCHours()

/** Mensagem do primeiro problema, ou null. */
export function problemaNoExpediente(e: Expediente): string | null {
  if (e.semana.length !== 7) return 'A semana precisa de sete dias'
  if (e.semana.every((d) => d.length === 0)) return 'Deixe ao menos um dia aberto'
  for (const dia of e.semana) {
    let fim = -1
    for (const f of dia) {
      if (f.de < 0 || f.ate > 1440 || f.de >= f.ate) return 'O fim da faixa precisa vir depois do início'
      if (f.de < fim) return 'Faixas do mesmo dia não podem se sobrepor'
      fim = f.ate
    }
  }
  return null
}

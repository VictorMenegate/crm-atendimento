import { useState, type ReactNode } from 'react'
import type { Acao, Condicao, Gatilho, Passo, Regra, TipoGatilho } from '../../core/automacao.ts'
import { CANAIS } from '../../core/canais.ts'
import { PRIORIDADES } from '../../core/sla.ts'
import type { Base } from '../../server/rotas/ajustes.ts'
import type { ItemDaCaixa } from '../../server/rotas/caixa.ts'
import type { PainelDeRegras } from '../../server/rotas/regras.ts'
import { NOME_PRIORIDADE, NOME_STATUS, quando, useAoPulsar, useSessao } from '../contexto.tsx'
import { api, useDados } from '../kit/api.ts'
import { Botao, Campo, Cartao, Dialogo, Estado, Selo, tentar, Topo, Vazio, type Tom } from '../kit/ui.tsx'

const GATILHOS: Record<TipoGatilho, string> = { conversa_criada: 'começa uma conversa', mensagem_cliente: 'chega mensagem', etiqueta_adicionada: 'ganha etiqueta', prioridade_mudou: 'muda a prioridade', status_mudou: 'muda o estado', sla_em_risco: 'o prazo entra em risco' }
const CAMPOS: Record<Condicao['campo'], string> = { texto: 'texto', canal: 'canal', prioridade: 'prioridade', etiqueta: 'etiqueta', expediente: 'expediente', dono: 'dono' }
const ACOES: Record<Acao['tipo'], string> = { etiquetar: 'pôr etiqueta', desetiquetar: 'tirar etiqueta', prioridade: 'mudar prioridade para', fila: 'mandar para a fila', atribuir: 'atribuir a', responder: 'responder', nota: 'anotar', status: 'mudar estado para' }
const RESULTADO: Record<Passo['resultado'], [string, Tom]> = { rodou: ['Rodou', 'bom'], sem_efeito: ['Sem efeito', 'neutro'], laco: ['Laço barrado', 'aviso'], condicao: ['Condição não bateu', 'neutro'] }

/** Valores possíveis para um campo, gatilho ou ação; null quando é texto livre. */
function opcoes(tipo: string, base: Base): [string, string][] | null {
  const lista = (l: { id: number; nome: string }[]) => l.map((x): [string, string] => [String(x.id), x.nome])
  switch (tipo) {
    case 'canal': return Object.values(CANAIS).map((c) => [c.id, c.nome])
    case 'prioridade': case 'prioridade_mudou': return PRIORIDADES.map((p) => [p, NOME_PRIORIDADE[p]])
    case 'etiqueta': case 'etiquetar': case 'desetiquetar': case 'etiqueta_adicionada': return lista(base.etiquetas)
    case 'fila': return lista(base.filas)
    case 'atribuir': return lista(base.pessoas)
    case 'expediente': return [['aberto', 'aberto'], ['fechado', 'fechado']]
    case 'dono': return [['com', 'tem'], ['sem', 'não tem']]
    case 'status_mudou': return Object.entries(NOME_STATUS)
    case 'status': return [['resolvida', 'Resolvida'], ['aberta', 'Aberta']]
    default: return null
  }
}
const nomear = (tipo: string, valor: string, base: Base) => opcoes(tipo, base)?.find(([v]) => v === valor)?.[1] ?? valor

function condicao(c: Condicao, base: Base): string {
  const nega = c.op === 'nao_e'
  if (c.campo === 'texto') return `texto ${nega ? 'não tem' : 'tem'} ${c.valor.split(',').map((t) => t.trim()).filter(Boolean).join(' ou ')}`
  if (c.campo === 'dono') return (c.valor === 'com') === nega ? 'não tem dono' : 'tem dono'
  if (c.campo === 'etiqueta') return `${nega ? 'não tem' : 'tem'} etiqueta ${nomear('etiqueta', c.valor, base)}`
  return `${CAMPOS[c.campo]} ${nega ? 'não é ' : c.campo === 'expediente' ? '' : 'é '}${nomear(c.campo, c.valor, base)}`
}

function Frase({ r }: { r: Pick<Regra, 'gatilho' | 'condicoes' | 'acoes'> }) {
  const { base } = useSessao()
  return (
    <p className="frase">
      <em>Quando</em> <b>{GATILHOS[r.gatilho.tipo]}{r.gatilho.valor && ` ${nomear(r.gatilho.tipo, r.gatilho.valor, base)}`}</b>
      {r.condicoes.map((c, i) => <span key={i}><em>{i ? 'e' : 'se'}</em> <b>{condicao(c, base)}</b></span>)}
      {r.acoes.map((a, i) => <span key={i}><em>{i ? 'e' : 'então'}</em> <b className="acao">{ACOES[a.tipo]} {a.tipo === 'responder' || a.tipo === 'nota' ? `“${a.valor.length > 44 ? `${a.valor.slice(0, 44).trimEnd()}…` : a.valor}”` : nomear(a.tipo, a.valor, base)}</b></span>)}
    </p>
  )
}

function Valor({ tipo, valor, aoTrocar, vazio }: { tipo: string; valor: string; aoTrocar: (v: string) => void; vazio?: string }) {
  const { base } = useSessao()
  const lista = opcoes(tipo, base)
  if (!lista) return tipo === 'texto' ? <input aria-label="Palavras" placeholder="palavra, frase, come*" value={valor} onChange={(e) => aoTrocar(e.target.value)} /> : <textarea aria-label="Texto" rows={2} value={valor} onChange={(e) => aoTrocar(e.target.value)} />
  return <select aria-label="Valor" value={valor} onChange={(e) => aoTrocar(e.target.value)}>{vazio && <option value="">{vazio}</option>}{lista.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select>
}
const Escolha = <T extends string>(p: { rotulo: string; valor: T; mapa: Record<T, string>; aoTrocar: (v: T) => void }) => (
  <select aria-label={p.rotulo} value={p.valor} onChange={(e) => p.aoTrocar(e.target.value as T)}>{(Object.entries(p.mapa) as [T, string][]).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select>
)
const COM_VALOR = ['etiqueta_adicionada', 'prioridade_mudou', 'status_mudou']

function Editor({ regra, aoFechar }: { regra: Regra | null; aoFechar: () => void }) {
  const { base, eu } = useSessao()
  const [nome, setNome] = useState(regra?.nome ?? '')
  const [gatilho, setGatilho] = useState<Gatilho>(regra?.gatilho ?? { tipo: 'mensagem_cliente' })
  const [condicoes, setCondicoes] = useState<Condicao[]>(regra?.condicoes ?? [])
  const [acoes, setAcoes] = useState<Acao[]>(regra?.acoes ?? [{ tipo: 'etiquetar', valor: String(base.etiquetas[0]?.id ?? '') }])
  const [conversaId, setConversaId] = useState('')
  const [ensaio, setEnsaio] = useState<{ efeitos: { regraId: number; acao: Acao }[]; passos: Passo[]; nomes: Record<string, string>; lacos: number[][] } | null>(null)
  const conversas = useDados<{ itens: ItemDaCaixa[] }>(`/api/caixa?visao=todas&eu=${eu}`)
  const primeiro = (tipo: string) => opcoes(tipo, base)?.[0]?.[0] ?? ''
  const corpo = { nome: nome.trim() || 'Sem nome', ativa: regra?.ativa ?? true, gatilho, condicoes, acoes }
  const trocar = <T,>(l: T[], i: number, x: T) => l.map((y, j) => (j === i ? x : y))
  // Qualquer mudança invalida o resultado do ensaio.
  const mudou = <T,>(f: (x: T) => void) => (x: T) => { setEnsaio(null); f(x) }
  const g = mudou(setGatilho), c = mudou(setCondicoes), a = mudou(setAcoes)
  const salvar = async () => { if (await tentar(() => (regra ? api(`/api/regras/${regra.id}`, 'PUT', { ...corpo, nome }) : api('/api/regras', 'POST', { ...corpo, nome })), 'Automação salva')) aoFechar() }
  const apagar = async () => { if (await tentar(() => api(`/api/regras/${regra!.id}`, 'DELETE'), 'Automação apagada')) aoFechar() }
  const ensaiar = () => tentar(async () => setEnsaio(await api('/api/regras/ensaio', 'POST', { ...corpo, id: regra?.id ?? null, conversaId: Number(conversaId) })))
  const linha = (chave: number, tirar: (() => void) | null, filhos: ReactNode) => <div key={chave} className="linha-regra">{filhos}{tirar && <Botao pequeno tipo="fantasma" aria-label="Tirar" onClick={tirar}>×</Botao>}</div>
  return (
    <Dialogo largo titulo={regra ? 'Editar automação' : 'Nova automação'} aoFechar={aoFechar} pe={<>{regra && <Botao tipo="perigo" onClick={apagar}>Apagar</Botao>}<Botao tipo="primario" disabled={!nome.trim() || !acoes.length || [...condicoes, ...acoes].some((x) => !x.valor.trim())} onClick={salvar}>Salvar</Botao></>}>
      <Campo rotulo="Nome">{(i) => <input id={i} maxLength={120} value={nome} onChange={(e) => setNome(e.target.value)} />}</Campo>
      <div className="bloco-regra"><h3>Quando</h3>{linha(0, null, <><Escolha rotulo="Gatilho" valor={gatilho.tipo} mapa={GATILHOS} aoTrocar={(tipo) => g({ tipo })} />{COM_VALOR.includes(gatilho.tipo) && <Valor tipo={gatilho.tipo} valor={gatilho.valor ?? ''} vazio="Qualquer" aoTrocar={(v) => g({ tipo: gatilho.tipo, ...(v ? { valor: v } : {}) })} />}</>)}</div>
      <div className="bloco-regra"><h3>Se</h3>{condicoes.map((x, i) => linha(i, () => c(condicoes.filter((_, j) => j !== i)), <>
        <Escolha rotulo="Campo" valor={x.campo} mapa={CAMPOS} aoTrocar={(campo) => c(trocar(condicoes, i, { campo, op: 'e', valor: primeiro(campo) }))} />
        <Escolha rotulo="Comparação" valor={x.op} mapa={x.campo === 'texto' ? { e: 'tem', nao_e: 'não tem' } : { e: 'é', nao_e: 'não é' }} aoTrocar={(op) => c(trocar(condicoes, i, { ...x, op }))} />
        <Valor tipo={x.campo} valor={x.valor} aoTrocar={(valor) => c(trocar(condicoes, i, { ...x, valor }))} /></>))}
        {condicoes.length < 6 && <Botao pequeno onClick={() => c([...condicoes, { campo: 'texto', op: 'e', valor: '' }])}>Condição</Botao>}</div>
      <div className="bloco-regra"><h3>Então</h3>{acoes.map((x, i) => linha(i, acoes.length > 1 ? () => a(acoes.filter((_, j) => j !== i)) : null, <>
        <Escolha rotulo="Ação" valor={x.tipo} mapa={ACOES} aoTrocar={(tipo) => a(trocar(acoes, i, { tipo, valor: primeiro(tipo) }))} />
        <Valor tipo={x.tipo} valor={x.valor} aoTrocar={(valor) => a(trocar(acoes, i, { ...x, valor }))} /></>))}
        {acoes.length < 6 && <Botao pequeno onClick={() => a([...acoes, { tipo: 'prioridade', valor: 'alta' }])}>Ação</Botao>}</div>
      <div className="ensaio"><h3>Ensaiar numa conversa</h3>
        <div className="linha-flex"><select className="cresce" aria-label="Conversa" value={conversaId} onChange={(e) => { setEnsaio(null); setConversaId(e.target.value) }}><option value="">Escolha</option>{conversas.dados?.itens.map((x) => <option key={x.id} value={x.id}>{x.cliente}: {x.assunto}</option>)}</select><Botao disabled={!conversaId} onClick={ensaiar}>Ensaiar</Botao></div>
        {ensaio && (ensaio.passos.length === 0 ? <p className="mudo">Nada aconteceria.</p> : <ol>{ensaio.passos.map((p, i) => <li key={i}><Selo tom={RESULTADO[p.resultado][1]}>{RESULTADO[p.resultado][0]}</Selo> {p.regraId === (regra?.id ?? 0) ? <b>Esta regra</b> : ensaio.nomes[p.regraId]}{p.resultado === 'rodou' && <small>{ensaio.efeitos.filter((e) => e.regraId === p.regraId).map((e) => `${ACOES[e.acao.tipo]} ${nomear(e.acao.tipo, e.acao.valor, base)}`).join('; ')}</small>}</li>)}</ol>)}
        {ensaio?.lacos.some((l) => l.includes(regra?.id ?? 0)) && <p className="tom-aviso">Esta regra pode entrar em laço com outra.</p>}</div>
    </Dialogo>
  )
}

export function Automacoes() {
  const painel = useDados<PainelDeRegras>('/api/regras')
  const [edita, setEdita] = useState<Regra | 'nova' | null>(null)
  useAoPulsar(painel.recarregar)
  const d = painel.dados
  const ligar = async (r: Regra) => { await tentar(() => api(`/api/regras/${r.id}`, 'PUT', { nome: r.nome, ativa: !r.ativa, gatilho: r.gatilho, condicoes: r.condicoes, acoes: r.acoes })); await painel.recarregar() }
  return (
    <>
      <Topo titulo="Automações"><Botao tipo="primario" onClick={() => setEdita('nova')}>Nova automação</Botao></Topo>
      <Estado {...painel}>{d && <>
        {d.lacos.map((l) => <div key={l.join()} className="alerta-laco" role="note"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12a7 7 0 0 1 12-5l2 2M19 12a7 7 0 0 1-12 5l-2-2M19 4v5h-5M5 20v-5h5" /></svg><p><b>{l.map((i) => d.regras.find((r) => r.id === i)?.nome).join(' ⇄ ')}</b>{l.length > 1 ? 'Uma aciona a outra.' : 'Aciona a si mesma.'} Cada regra roda uma vez por evento, então o ciclo para sozinho.</p></div>)}
        <div className="duas">
          <ul className="regras">{d.regras.map((r) => (
            <li key={r.id} className={r.ativa ? '' : 'desligada'}><header><label className="chave"><input type="checkbox" role="switch" checked={r.ativa} aria-label={`Ligar ${r.nome}`} onChange={() => ligar(r)} /></label><h2>{r.nome}</h2><small className="mudo">{r.rodou ? `${r.rodou}×` : 'Nunca rodou'}</small><Botao pequeno onClick={() => setEdita(r)}>Editar</Botao></header><Frase r={r} /></li>))}
            {!d.regras.length && <Vazio>Nenhuma automação</Vazio>}</ul>
          <Cartao titulo="Últimas execuções">{d.execucoes.length ? <ul className="execucoes">{d.execucoes.map((x) => <li key={x.id}><a href={`#/conversa/${x.conversaId}`}>{x.cliente}</a><time className="mudo">{quando(x.em)}</time><small>{d.regras.find((r) => r.id === x.regraId)?.nome}</small>{x.resultado !== 'rodou' && <Selo tom={RESULTADO[x.resultado][1]}>{RESULTADO[x.resultado][0]}</Selo>}</li>)}</ul> : <Vazio>Nenhuma ainda</Vazio>}</Cartao>
        </div>
      </>}</Estado>
      {edita && <Editor regra={edita === 'nova' ? null : edita} aoFechar={() => { setEdita(null); void painel.recarregar() }} />}
    </>
  )
}

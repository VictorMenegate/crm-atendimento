import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CANAIS, vetoDoCanal } from '../../core/canais.ts'
import type { Pedaco, Status } from '../../core/sla.ts'
import { preencher, primeiroNome } from '../../core/texto.ts'
import type { Detalhe, Linha } from '../../server/rotas/caixa.ts'
import { Avatar, IconeCanal } from '../comum.tsx'
import { aHora, diaRelativo, duracao, momento, NOME_STATUS, TOM_SLA, useAoPulsar, useSessao } from '../contexto.tsx'
import { api, useDados } from '../kit/api.ts'
import { Botao, Estado, Selo, tentar } from '../kit/ui.tsx'
import { Painel } from './Painel.tsx'

export type Agir = (caminho: string, corpo?: unknown, metodo?: string, ok?: string) => Promise<boolean>

const NOME_PEDACO: Record<Pedaco['tipo'], string> = { correndo: 'Correndo', pausado: 'Aguardando cliente', excedido: 'Além da meta', restante: 'Resta' }
function Fita({ d }: { d: Detalhe }) {
  const { resolucao, resposta, status } = d.sla
  const total = d.fita.reduce((s, p) => s + p.util, 0)
  let soma = 0
  let falta = resolucao.meta
  let marco = 0
  for (const p of d.fita) {
    soma += p.util
    if (p.tipo !== 'pausado' && falta > 0) { falta -= p.util; marco = soma }
  }
  return (
    <div className="sla">
      <div className="sla-textos">
        {resposta ? (
          <strong className={`tom-${TOM_SLA[resposta.situacao]}`}>
            {resposta.resta < 0 ? `Resposta atrasada ${duracao(resposta.resta)}` : `Responder em ${duracao(resposta.resta)}`}{resposta.venceEm && <small> até {momento(resposta.venceEm)}</small>}
          </strong>
        ) : <strong>{status === 'aberta' ? 'Respondida' : NOME_STATUS[status]}</strong>}
        <span>Resolução <b className={resolucao.situacao === 'no_prazo' ? '' : `tom-${TOM_SLA[resolucao.situacao]}`}>{duracao(resolucao.consumido)}</b> de {duracao(resolucao.meta)}</span>
      </div>
      <div className="fita" role="img" aria-label={d.fita.map((p) => `${NOME_PEDACO[p.tipo]}: ${duracao(p.util)}`).join('; ')}>
        {d.fita.map((p, i) => <i key={i} className={p.tipo} style={{ flexGrow: p.util }} title={`${NOME_PEDACO[p.tipo]}: ${duracao(p.util)}`} />)}
        {total > 0 && falta <= 0 && marco < total && <u style={{ left: `${(marco / total) * 100}%` }} title="Meta" />}
      </div>
    </div>
  )
}

function LinhaDoTempo({ d }: { d: Detalhe }) {
  const { base } = useSessao()
  const ref = useRef<HTMLDivElement>(null)
  const quantas = d.linhas.length
  useLayoutEffect(() => { const e = ref.current!; e.scrollTop = e.scrollHeight }, [quantas, d.digitando])
  let dia = ''
  const nome = (l: Linha) => primeiroNome(base.pessoas.find((p) => p.id === l.pessoaId)?.nome ?? '')
  return (
    <div className="linhas" ref={ref} aria-live="polite">
      {d.linhas.map((l) => {
        const esteDia = diaRelativo(l.em, true)
        const separador = esteDia !== dia && <div className="dia">{esteDia}</div>
        dia = esteDia
        const fala = l.tipo === 'cliente' || l.tipo === 'equipe' || l.tipo === 'robo' || l.tipo === 'nota'
        return (
          <div key={l.id} className={`linha l-${fala ? l.tipo : 'evento'}`}>
            {separador}
            {fala ? <div className="balao"><p>{l.texto}</p><small>{l.tipo === 'equipe' ? `${nome(l)} · ` : l.tipo === 'robo' ? 'Robô · ' : l.tipo === 'nota' ? `Nota${l.pessoaId ? ` de ${nome(l)}` : ''} · ` : ''}{aHora(l.em)}</small></div>
              : <span>{l.texto} · {aHora(l.em)}</span>}
          </div>
        )
      })}
      {d.digitando && <div className="linha l-cliente"><div className="balao digitando" role="status" aria-label="Cliente digitando"><i /><i /><i /></div></div>}
    </div>
  )
}

/** Rascunhos sobrevivem à troca de conversa. */
const rascunhos = new Map<number, string>()

function Compositor({ d, agir }: { d: Detalhe; agir: Agir }) {
  const { base, eu } = useSessao()
  const id = d.conversa.id
  const canal = CANAIS[d.conversa.canal]
  const [texto, setTexto] = useState(rascunhos.get(id) ?? '')
  const [nota, setNota] = useState(false)
  const [depois, setDepois] = useState<Status>('aguardando')
  const [menu, setMenu] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  // O que estava na tela quando a pessoa começou a escrever, para o servidor perceber se um colega respondeu antes.
  const visto = useRef<number | null>(null)
  const ultima = d.linhas.at(-1)?.id ?? 0
  const campo = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { rascunhos.set(id, texto) }, [id, texto])

  const variaveis = { ...d.variaveis, atendente: primeiroNome(base.pessoas.find((p) => p.id === eu)?.nome ?? '') }
  const pronto = preencher(texto, variaveis)
  const veto = nota || !texto.trim() ? null : pronto.faltam.length ? `Falta preencher: ${pronto.faltam.join(', ')}` : vetoDoCanal(canal, pronto.texto)
  const comando = !nota && /^\/[\w-]*$/.test(texto) ? texto.slice(1) : null
  const opcoes = menu || comando !== null ? base.respostas.filter((r) => r.atalho.startsWith(comando ?? '')) : []

  const mudar = (t: string) => { if (!texto) visto.current = ultima; setTexto(t) }
  const inserir = (modelo: string) => {
    const novo = preencher(modelo, variaveis).texto
    mudar(comando !== null || !texto ? novo : `${texto.trimEnd()}\n${novo}`)
    setMenu(false)
    campo.current?.focus()
  }
  const enviar = async () => {
    if (!texto.trim() || veto || ocupado) return
    setOcupado(true)
    const ok = nota ? await agir('/notas', { por: eu, texto }) : await agir('/mensagens', { por: eu, texto, depois, vistoAte: visto.current ?? ultima })
    // Depois de um conflito, a tela já mostra a resposta do colega: a próxima tentativa é consciente.
    visto.current = null
    if (ok) setTexto('')
    setOcupado(false)
  }
  return (
    <form className={`compositor ${nota ? 'de-nota' : ''}`} onSubmit={(e) => { e.preventDefault(); void enviar() }}>
      {opcoes.length > 0 && <ul className="prontas">{opcoes.map((r) => <li key={r.id}><button type="button" onClick={() => inserir(r.texto)}><b>/{r.atalho}</b>{r.titulo}</button></li>)}</ul>}
      <div className="modos"><button type="button" aria-pressed={!nota} onClick={() => setNota(false)}>Responder</button><button type="button" aria-pressed={nota} onClick={() => setNota(true)}>Nota interna</button>
        {!nota && <button type="button" className="abrir-prontas" aria-expanded={menu} onClick={() => setMenu(!menu)}>Respostas prontas</button>}</div>
      <textarea ref={campo} rows={3} aria-label={nota ? 'Nota interna' : 'Resposta'} placeholder={nota ? 'Só a equipe vê' : 'Escreva ou digite / para uma resposta pronta'} value={texto} onChange={(e) => mudar(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void enviar() }
          else if (e.key === 'Enter' && comando !== null && opcoes[0]) { e.preventDefault(); inserir(opcoes[0].texto) }
          else if (e.key === 'Escape') setMenu(false)
        }} />
      <div className="linha-flex">
        <small className={`cresce ${veto ? 'tom-ruim' : 'mudo'}`}>{veto ?? (nota || canal.limite - pronto.texto.length > 200 ? '' : `${canal.limite - pronto.texto.length} restantes`)}</small>
        {!nota && <select aria-label="Depois de enviar" value={depois} onChange={(e) => setDepois(e.target.value as Status)}><option value="aguardando">e aguardar</option><option value="aberta">e manter aberta</option><option value="resolvida">e resolver</option></select>}
        <Botao type="submit" tipo="primario" title="Ctrl + Enter" disabled={!texto.trim() || !!veto || ocupado}>{nota ? 'Anotar' : 'Enviar'}</Botao>
      </div>
    </form>
  )
}

export function Conversa({ id, aoMudar }: { id: number; aoMudar: () => Promise<void> }) {
  const { base, eu } = useSessao()
  const dados = useDados<Detalhe>(`/api/conversas/${id}`)
  const [painel, setPainel] = useState(false)
  useAoPulsar(dados.recarregar)
  const agir: Agir = async (caminho, corpo, metodo = 'POST', ok) => {
    const certo = await tentar(() => api(`/api/conversas/${id}${caminho}`, metodo, corpo), ok)
    await Promise.all([dados.recarregar(), aoMudar()])
    return certo
  }
  const d = dados.dados
  if (!d) return <section className="conversa"><div className="espera"><Estado {...dados}>{null}</Estado></div></section>
  const dono = base.pessoas.find((p) => p.id === d.conversa.pessoa_id)
  const status = (s: Status) => agir('/status', { por: eu, status: s })
  return (
    <>
      <section className={`conversa ${painel ? 'atras' : ''}`} aria-label={`Conversa com ${d.cliente.nome}`}>
        <header>
          <a className="voltar" href="#/" aria-label="Voltar para a lista">‹</a>
          <div className="cresce titulo-conversa"><h2>{d.conversa.assunto}</h2><p><IconeCanal canal={d.conversa.canal} />{d.cliente.nome}<span className="so-largo">{dono ? <><Avatar nome={dono.nome} />{primeiroNome(dono.nome)}</> : <Selo tom="aviso">Sem dono</Selo>}</span></p></div>
          <Botao pequeno className="ver-painel" aria-expanded={painel} onClick={() => setPainel(true)}>Detalhes</Botao>
          {d.conversa.status === 'resolvida' ? <Botao pequeno onClick={() => status('aberta')}>Reabrir</Botao> : <Botao pequeno onClick={() => status('resolvida')}>Resolver</Botao>}
        </header>
        <Fita d={d} />
        <LinhaDoTempo d={d} />
        <Compositor d={d} agir={agir} />
      </section>
      <Painel d={d} agir={agir} aberto={painel} aoFechar={() => setPainel(false)} />
    </>
  )
}

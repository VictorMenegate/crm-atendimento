import { useEffect, useState } from 'react'
import { CANAIS } from '../../core/canais.ts'
import { primeiroNome } from '../../core/texto.ts'
import type { ItemDaCaixa, Visao } from '../../server/rotas/caixa.ts'
import { Avatar, Etiqueta, IconeCanal } from '../comum.tsx'
import { duracao, NOME_PRIORIDADE, quando, TOM_SLA, useAoPulsar, useSessao } from '../contexto.tsx'
import { api, useDados } from '../kit/api.ts'
import { ir } from '../kit/rota.ts'
import { Botao, Estado, tentar, Vazio } from '../kit/ui.tsx'
import { Conversa } from './Conversa.tsx'

const VISOES: [Visao, string][] = [['minhas', 'Minhas'], ['fila', 'Fila'], ['todas', 'Abertas'], ['aguardando', 'Pausadas'], ['resolvidas', 'Feitas']]

/** O pavio queima com o tempo útil: some quando o prazo acaba. */
function Pavio({ item }: { item: ItemDaCaixa }) {
  const r = item.sla.resposta ?? item.sla.resolucao
  if (item.sla.status !== 'aberta') return null
  return <i className={`pavio tom-${TOM_SLA[r.situacao]}`} aria-hidden="true"><b style={{ width: `${Math.max(0, Math.min(1, r.resta / r.meta)) * 100}%` }} /></i>
}
function Prazo({ item }: { item: ItemDaCaixa }) {
  const { sla } = item
  if (sla.status !== 'aberta') return <time className="mudo">{quando(item.mudouEm)}</time>
  if (!sla.resposta) return <time className="mudo" title="Respondida; conta o prazo de resolução">{duracao(sla.resolucao.resta)}</time>
  return <time className={`prazo tom-${TOM_SLA[sla.resposta.situacao]}`} title="Tempo útil para responder">{sla.resposta.resta < 0 ? '−' : ''}{duracao(sla.resposta.resta)}</time>
}

export function Caixa({ id }: { id: number | null }) {
  const { base, eu } = useSessao()
  const [visao, setVisao] = useState<Visao>('minhas')
  const [canal, setCanal] = useState('')
  const [busca, setBusca] = useState('')
  const [fixa, setFixa] = useState<number | null>(null)
  const lista = useDados<{ itens: ItemDaCaixa[]; contas: Record<Visao, number> }>(`/api/caixa?${new URLSearchParams({ visao, eu: String(eu), q: busca, canal })}`)
  useAoPulsar(lista.recarregar)

  const primeira = lista.dados?.itens[0]?.id
  // Fixa a primeira ao entrar: a ordem muda sozinha e não pode trocar a conversa embaixo de quem digita.
  useEffect(() => { if (id === null && fixa === null && primeira && matchMedia('(min-width: 761px)').matches) setFixa(primeira) }, [id, fixa, primeira])
  const atual = id ?? fixa

  const proxima = () => tentar(async () => { const r = await api<{ id: number }>('/api/proxima', 'POST', { por: eu }); setVisao('minhas'); ir(`/conversa/${r.id}`); await lista.recarregar() })
  const simular = () => tentar(async () => { const r = await api<{ conversaId: number }>('/api/simular', 'POST', {}); setVisao('todas'); ir(`/conversa/${r.conversaId}`); await lista.recarregar() }, 'Novo contato simulado')

  return (
    <div className={`caixa ${id !== null ? 'com-conversa' : ''}`}>
      <section className="lista" aria-label="Conversas">
        <header>
          <div className="linha-flex"><h1 className="cresce">Caixa</h1><Botao pequeno tipo="fantasma" title="Um cliente inventado escreve agora" onClick={simular}>Simular</Botao><Botao pequeno tipo="primario" onClick={proxima}>Pegar próxima</Botao></div>
          <div className="linha-flex"><input type="search" className="cresce" aria-label="Buscar" placeholder="Buscar" value={busca} onChange={(e) => setBusca(e.target.value)} />
            <select aria-label="Canal" value={canal} onChange={(e) => setCanal(e.target.value)}><option value="">Canais</option>{Object.values(CANAIS).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></div>
          <div className="visoes" role="tablist">{VISOES.map(([v, rotulo]) => <button type="button" role="tab" key={v} aria-selected={v === visao} onClick={() => setVisao(v)}>{rotulo}{v !== 'resolvidas' && <b>{lista.dados?.contas[v] ?? ''}</b>}</button>)}</div>
        </header>
        <Estado {...lista}>
          {lista.dados?.itens.length === 0 && <Vazio>Nenhuma conversa</Vazio>}
          <ul>{lista.dados?.itens.map((i) => {
            const dono = base.pessoas.find((p) => p.id === i.pessoaId)
            return (
              <li key={i.id}><a href={`#/conversa/${i.id}`} aria-current={i.id === atual ? 'true' : undefined}>
                <span className="topo-item"><IconeCanal canal={i.canal} /><strong>{i.cliente}</strong><Prazo item={i} /></span>
                <span className="assunto">{i.assunto}</span>
                <span className="previa">{i.previaDe !== 'cliente' && <em>{i.previaDe === 'robo' ? 'Robô: ' : 'Equipe: '}</em>}{i.previa}</span>
                <span className="rodape-item">
                  {(i.prioridade === 'alta' || i.prioridade === 'urgente') && <span className={`prioridade p-${i.prioridade}`}>{NOME_PRIORIDADE[i.prioridade]}</span>}
                  {i.etiquetas.slice(0, 2).map((e) => <Etiqueta key={e} id={e} />)}
                  {visao !== 'minhas' && <span className="dono">{dono ? <><Avatar nome={dono.nome} />{primeiroNome(dono.nome)}</> : base.filas.find((f) => f.id === i.filaId)?.nome}</span>}
                </span>
                <Pavio item={i} />
              </a></li>
            )
          })}</ul>
        </Estado>
      </section>
      {atual === null ? <div className="sem-conversa"><Vazio>Escolha uma conversa</Vazio></div> : <Conversa key={atual} id={atual} aoMudar={lista.recarregar} />}
    </div>
  )
}

import { useState } from 'react'
import { PRIORIDADES } from '../../core/sla.ts'
import type { Detalhe } from '../../server/rotas/caixa.ts'
import { Etiqueta } from '../comum.tsx'
import { NOME_PRIORIDADE, NOME_STATUS, oDia, quando, useSessao } from '../contexto.tsx'
import { dinheiro } from '../kit/formato.ts'
import { Botao, Campo, Dialogo, Selo } from '../kit/ui.tsx'
import type { Agir } from './Conversa.tsx'
import { NovoNegocio } from './Funil.tsx'

function Transferir({ d, agir, aoFechar }: { d: Detalhe; agir: Agir; aoFechar: () => void }) {
  const { base, eu } = useSessao()
  const [alvo, setAlvo] = useState('')
  const [motivo, setMotivo] = useState('')
  const [tipo, id] = alvo.split(':')
  const enviar = async () => { if (await agir('/transferir', { por: eu, [tipo!]: Number(id), motivo }, 'POST', 'Transferida')) aoFechar() }
  return (
    <Dialogo titulo="Transferir" aoFechar={aoFechar} pe={<Botao tipo="primario" disabled={!alvo} onClick={enviar}>Transferir</Botao>}>
      <Campo rotulo="Para">{(c) => <select id={c} value={alvo} onChange={(e) => setAlvo(e.target.value)}><option value="">Escolha</option>
        <optgroup label="Pessoas">{base.pessoas.filter((p) => p.id !== d.conversa.pessoa_id).map((p) => <option key={p.id} value={`pessoaId:${p.id}`} disabled={!p.disponivel && p.id !== eu}>{p.nome} ({p.disponivel ? `${p.carga} de ${p.capacidade}` : 'ausente'})</option>)}</optgroup>
        <optgroup label="Filas">{base.filas.map((f) => <option key={f.id} value={`filaId:${f.id}`}>{f.nome}</option>)}</optgroup></select>}</Campo>
      <Campo rotulo="Motivo">{(c) => <textarea id={c} rows={3} maxLength={300} value={motivo} onChange={(e) => setMotivo(e.target.value)} />}</Campo>
    </Dialogo>
  )
}

export function Painel({ d, agir, aberto, aoFechar }: { d: Detalhe; agir: Agir; aberto: boolean; aoFechar: () => void }) {
  const { base, eu } = useSessao()
  const [dialogo, setDialogo] = useState<'transferir' | 'negocio' | null>(null)
  const [fala, setFala] = useState('')
  const { conversa: v, cliente } = d
  const livres = base.etiquetas.filter((e) => !d.etiquetas.includes(e.id))
  return (
    <aside className={`painel ${aberto ? 'aberto' : ''}`} aria-label="Detalhes">
      <Botao pequeno className="fechar-painel" onClick={aoFechar}>‹ Conversa</Botao>
      <section>
        <h3><a href={`#/clientes/${cliente.id}`}>{cliente.nome}</a></h3>
        <p className="mudo">{[cliente.cidade, cliente.uf].filter(Boolean).join(', ') || 'Sem cidade'}</p>
        {cliente.email && <p className="quebra">{cliente.email}</p>}{cliente.telefone && <p>{cliente.telefone}</p>}
        {cliente.saiuEm && <Selo tom="aviso">Fora das campanhas</Selo>}
      </section>
      <section className="props">
        <label><span>Prioridade</span><select value={v.prioridade} onChange={(e) => agir('/prioridade', { por: eu, prioridade: e.target.value })}>{PRIORIDADES.map((p) => <option key={p} value={p}>{NOME_PRIORIDADE[p]}</option>)}</select></label>
        <div><span>Dono</span><b>{base.pessoas.find((p) => p.id === v.pessoa_id)?.nome ?? 'Ninguém'}</b></div>
        <div><span>Fila</span><b>{base.filas.find((f) => f.id === v.fila_id)?.nome}</b></div>
        {v.status !== 'resolvida' && <div className="linha-flex">{v.pessoa_id !== eu && <Botao pequeno onClick={() => agir('/transferir', { por: eu, pessoaId: eu })}>Assumir</Botao>}<Botao pequeno onClick={() => setDialogo('transferir')}>Transferir</Botao></div>}
        <div className="etiquetas">{d.etiquetas.map((e) => <Etiqueta key={e} id={e} aoTirar={() => agir(`/etiquetas/${e}`, undefined, 'DELETE')} />)}
          {livres.length > 0 && <select aria-label="Adicionar etiqueta" value="" onChange={(e) => agir('/etiquetas', { etiquetaId: Number(e.target.value) })}><option value="">+ Etiqueta</option>{livres.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}</select>}</div>
      </section>
      <section><h3>Pedidos</h3>{d.pedidos.length ? <ul>{d.pedidos.map((p) => <li key={p.id} className={p.id === v.pedido_id ? 'em-foco' : ''}><b>{p.numero}</b><span>{dinheiro(p.total)}</span><small>{p.item}</small><small>{p.status}, {oDia(p.em)}</small></li>)}</ul> : <p className="mudo">Nenhum</p>}</section>
      <section><h3>Negócios<Botao pequeno tipo="fantasma" onClick={() => setDialogo('negocio')}>Criar</Botao></h3>{d.negocios.length ? <ul>{d.negocios.map((n) => <li key={n.id}><a href="#/funil">{n.titulo}</a><span>{dinheiro(n.valor)}</span><small>{n.status === 'aberto' ? n.etapa : n.status === 'ganho' ? 'Ganho' : 'Perdido'}</small></li>)}</ul> : <p className="mudo">Nenhum</p>}</section>
      {d.outras.length > 0 && <section><h3>Outras conversas</h3><ul>{d.outras.map((o) => <li key={o.id}><a href={`#/conversa/${o.id}`}>{o.assunto}</a><span className="mudo">{quando(o.mudouEm)}</span><small>{NOME_STATUS[o.status as keyof typeof NOME_STATUS]}</small></li>)}</ul></section>}
      <section className="simulador">
        <h3>Cliente simulado</h3>
        <label className="chave"><input type="checkbox" role="switch" checked={!!v.simular} onChange={(e) => agir('/simulador', { ligado: e.target.checked })} />Responde sozinho</label>
        <form onSubmit={async (e) => { e.preventDefault(); if (fala.trim() && await agir('/cliente', { texto: fala })) setFala('') }}>
          <input aria-label="Falar como cliente" placeholder="Falar como cliente" value={fala} onChange={(e) => setFala(e.target.value)} /><Botao type="submit" disabled={!fala.trim()}>Dizer</Botao></form>
      </section>
      {dialogo === 'transferir' && <Transferir d={d} agir={agir} aoFechar={() => setDialogo(null)} />}
      {dialogo === 'negocio' && <NovoNegocio cliente={{ id: cliente.id, nome: cliente.nome }} conversaId={v.id} aoFechar={(ok) => { setDialogo(null); if (ok) void agir('', undefined, 'GET') }} />}
    </aside>
  )
}

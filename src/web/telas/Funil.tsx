import { useState } from 'react'
import type { ClienteNaLista } from '../../server/rotas/clientes.ts'
import type { Negocio, Quadro } from '../../server/rotas/funil.ts'
import { Avatar } from '../comum.tsx'
import { oDia, useSessao } from '../contexto.tsx'
import { api, useDados } from '../kit/api.ts'
import { centavos, dinheiro, pct } from '../kit/formato.ts'
import { Botao, Campo, Cartao, Dialogo, Estado, Selo, Tabela, tentar, Topo } from '../kit/ui.tsx'

const emReais = (c: number) => (c / 100).toFixed(2).replace('.', ',')
const MOTIVOS = ['Preço', 'Prazo', 'Sem resposta', 'Comprou de outro', 'Adiou o projeto']

export function NovoNegocio({ cliente, conversaId = null, aoFechar }: { cliente?: { id: number; nome: string }; conversaId?: number | null; aoFechar: (criou: boolean) => void }) {
  const { base, eu } = useSessao()
  const [f, setF] = useState({ clienteId: String(cliente?.id ?? ''), titulo: '', valor: '', etapaId: String(base.etapas[0]!.id) })
  const valor = centavos(f.valor)
  const criar = async () => { if (await tentar(() => api('/api/negocios', 'POST', { clienteId: Number(f.clienteId), conversaId, pessoaId: eu, titulo: f.titulo, valor, etapaId: Number(f.etapaId) }), 'Negócio criado')) aoFechar(true) }
  return (
    <Dialogo titulo="Novo negócio" aoFechar={() => aoFechar(false)} pe={<Botao tipo="primario" disabled={!f.clienteId || !f.titulo.trim() || valor === null || valor < 0} onClick={criar}>Criar</Botao>}>
      {cliente ? <p>{cliente.nome}</p> : <EscolherCliente valor={f.clienteId} aoTrocar={(clienteId) => setF({ ...f, clienteId })} />}
      <Campo rotulo="Título">{(i) => <input id={i} maxLength={120} value={f.titulo} onChange={(e) => setF({ ...f, titulo: e.target.value })} />}</Campo>
      <div className="grade g3"><Campo rotulo="Valor (R$)">{(i) => <input id={i} inputMode="decimal" value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} />}</Campo>
        <Campo rotulo="Etapa">{(i) => <select id={i} value={f.etapaId} onChange={(e) => setF({ ...f, etapaId: e.target.value })}>{base.etapas.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}</select>}</Campo></div>
    </Dialogo>
  )
}
function EscolherCliente({ valor, aoTrocar }: { valor: string; aoTrocar: (id: string) => void }) {
  const lista = useDados<ClienteNaLista[]>('/api/clientes')
  return <Campo rotulo="Cliente">{(i) => <select id={i} value={valor} onChange={(e) => aoTrocar(e.target.value)}><option value="">Escolha</option>{[...(lista.dados ?? [])].sort((a, b) => a.nome.localeCompare(b.nome)).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select>}</Campo>
}

function Editar({ n, quadro, aoFechar }: { n: Negocio; quadro: Quadro; aoFechar: () => void }) {
  const { base } = useSessao()
  const [f, setF] = useState({ titulo: n.titulo, valor: emReais(n.valor), pessoaId: String(n.pessoaId ?? ''), etapaId: String(n.etapaId) })
  const [motivo, setMotivo] = useState<string | null>(null)
  const valor = centavos(f.valor)
  const fechar = async (corpo: unknown, ok: string) => { if (await tentar(() => api(`/api/negocios/${n.id}/fechar`, 'POST', corpo), ok)) aoFechar() }
  const salvar = async () => {
    const ok = await tentar(async () => {
      await api(`/api/negocios/${n.id}`, 'PATCH', { titulo: f.titulo, valor, pessoaId: f.pessoaId ? Number(f.pessoaId) : null })
      if (Number(f.etapaId) !== n.etapaId) await api(`/api/negocios/${n.id}/mover`, 'POST', { etapaId: Number(f.etapaId), indice: 0 })
    }, 'Salvo')
    if (ok) aoFechar()
  }
  return (
    <Dialogo titulo={n.cliente} aoFechar={aoFechar} pe={motivo === null
      ? <><Botao tipo="perigo" onClick={() => setMotivo('')}>Perder</Botao><Botao onClick={() => fechar({ resultado: 'ganho' }, 'Negócio ganho')}>Ganhar</Botao><Botao tipo="primario" disabled={!f.titulo.trim() || valor === null || valor < 0} onClick={salvar}>Salvar</Botao></>
      : <><Botao onClick={() => setMotivo(null)}>Voltar</Botao><Botao tipo="perigo" disabled={!motivo.trim()} onClick={() => fechar({ resultado: 'perdido', motivo }, 'Negócio perdido')}>Marcar como perdido</Botao></>}>
      {motivo !== null ? <Campo rotulo="Por que perdeu?">{(i) => <><input id={i} list="motivos" autoFocus maxLength={120} value={motivo} onChange={(e) => setMotivo(e.target.value)} /><datalist id="motivos">{MOTIVOS.map((m) => <option key={m} value={m} />)}</datalist></>}</Campo> : <>
        <Campo rotulo="Título">{(i) => <input id={i} maxLength={120} value={f.titulo} onChange={(e) => setF({ ...f, titulo: e.target.value })} />}</Campo>
        <div className="grade g3"><Campo rotulo="Valor (R$)">{(i) => <input id={i} inputMode="decimal" value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} />}</Campo>
          <Campo rotulo="Etapa">{(i) => <select id={i} value={f.etapaId} onChange={(e) => setF({ ...f, etapaId: e.target.value })}>{quadro.etapas.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}</select>}</Campo>
          <Campo rotulo="Responsável">{(i) => <select id={i} value={f.pessoaId} onChange={(e) => setF({ ...f, pessoaId: e.target.value })}><option value="">Ninguém</option>{base.pessoas.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}</select>}</Campo></div>
        <p className="linha-flex"><a href={`#/clientes/${n.clienteId}`}>Ficha</a>{n.conversaId && <a href={`#/conversa/${n.conversaId}`}>Conversa</a>}</p></>}
    </Dialogo>
  )
}

export function Funil() {
  const { base } = useSessao()
  const quadro = useDados<Quadro>('/api/funil')
  const [arrasta, setArrasta] = useState<number | null>(null)
  const [mira, setMira] = useState<{ etapa: number; indice: number } | null>(null)
  const [abre, setAbre] = useState<Negocio | null>(null)
  const [novo, setNovo] = useState(false)
  const q = quadro.dados
  const soltar = async () => {
    const alvo = mira
    const id = arrasta
    setMira(null); setArrasta(null)
    if (alvo && id !== null) { await tentar(() => api(`/api/negocios/${id}/mover`, 'POST', { etapaId: alvo.etapa, indice: alvo.indice })); await quadro.recarregar() }
  }
  const fechados = q?.negocios.filter((n) => n.status !== 'aberto').sort((a, b) => b.fechadoEm! - a.fechadoEm!) ?? []
  return (
    <>
      <Topo titulo="Funil"><Botao tipo="primario" onClick={() => setNovo(true)}>Novo negócio</Botao></Topo>
      <Estado {...quadro}>{q && <>
        <div className="previsao">
          <dl><div><dt>Em aberto</dt><dd>{dinheiro(q.resumo.total)}</dd></div><div><dt>Previsto pela chance</dt><dd>{dinheiro(q.resumo.previsto)}</dd></div><div><dt>Ganho</dt><dd>{dinheiro(q.resumo.ganho)}</dd></div><div><dt>Conversão</dt><dd>{q.resumo.conversao === null ? 'Sem fechados' : pct(q.resumo.conversao, 0)}</dd></div></dl>
        </div>
        <div className="quadro">{q.etapas.map((e, i) => {
          const r = q.resumo.colunas[i]!
          // Os índices da mira ignoram o cartão arrastado, como a regra de encaixe no servidor.
          const cartoes = q.negocios.filter((n) => n.status === 'aberto' && n.etapaId === e.id)
          const semEle = cartoes.filter((n) => n.id !== arrasta)
          return (
            <section key={e.id} className={mira?.etapa === e.id ? 'coluna alvo' : 'coluna'} aria-label={e.nome}
              onDragOver={(ev) => {
                ev.preventDefault()
                const pos = [...ev.currentTarget.querySelectorAll<HTMLElement>('[data-id]')].filter((x) => Number(x.dataset.id) !== arrasta)
                const antes = pos.findIndex((x) => { const b = x.getBoundingClientRect(); return ev.clientY < b.top + b.height / 2 })
                const indice = antes < 0 ? pos.length : antes
                if (mira?.etapa !== e.id || mira.indice !== indice) setMira({ etapa: e.id, indice })
              }} onDrop={(ev) => { ev.preventDefault(); void soltar() }}>
              <header><h2>{e.nome}<b>{r.quantos}</b></h2><p>{dinheiro(r.total)}</p><div className="chance" title={`Chance de ${e.chance}%`}><i style={{ width: `${e.chance}%` }} /></div><small>{e.chance}% viram {dinheiro(r.previsto)}</small></header>
              <ul>{cartoes.map((n) => {
                const dono = base.pessoas.find((p) => p.id === n.pessoaId)
                const aqui = mira?.etapa === e.id && semEle[mira.indice]?.id === n.id
                return (
                  <li key={n.id} data-id={n.id} className={`${n.id === arrasta ? 'saindo' : ''} ${aqui ? 'mira' : ''}`} draggable onDragStart={(ev) => { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', String(n.id)); setArrasta(n.id) }} onDragEnd={() => { setArrasta(null); setMira(null) }}>
                    <button type="button" onClick={() => setAbre(n)}><strong>{n.titulo}</strong><span>{n.cliente}</span><span className="pe-cartao"><b>{dinheiro(n.valor)}</b>{n.parado && <Selo tom="aviso">Parado</Selo>}{dono && <Avatar nome={dono.nome} />}</span></button>
                  </li>
                )
              })}{mira?.etapa === e.id && mira.indice >= semEle.length && <li className="fim-mira" aria-hidden="true" />}</ul>
            </section>
          )
        })}</div>
        <Cartao titulo="Fechados"><Tabela linhas={fechados} chave={(n) => n.id} vazio="Nenhum fechado" colunas={[
          { titulo: 'Negócio', ver: (n) => <>{n.titulo}<small>{n.cliente}</small></> }, { titulo: 'Resultado', ver: (n) => n.status === 'ganho' ? <Selo tom="bom">Ganho</Selo> : <><Selo>Perdido</Selo> <span className="mudo">{n.motivo}</span></> },
          { titulo: 'Em', ver: (n) => oDia(n.fechadoEm!) }, { titulo: 'Valor', num: true, ver: (n) => dinheiro(n.valor) },
          { titulo: '', num: true, ver: (n) => <Botao pequeno onClick={async () => { await tentar(() => api(`/api/negocios/${n.id}/reabrir`, 'POST')); await quadro.recarregar() }}>Reabrir</Botao> },
        ]} /></Cartao>
        {abre && <Editar n={abre} quadro={q} aoFechar={() => { setAbre(null); void quadro.recarregar() }} />}
        {novo && <NovoNegocio aoFechar={() => { setNovo(false); void quadro.recarregar() }} />}
      </>}</Estado>
    </>
  )
}

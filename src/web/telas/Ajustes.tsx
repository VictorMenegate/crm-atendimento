import { useState } from 'react'
import type { Faixa } from '../../core/expediente.ts'
import { PRIORIDADES } from '../../core/sla.ts'
import type { Base, Pessoa } from '../../server/rotas/ajustes.ts'
import { Avatar } from '../comum.tsx'
import { NOME_PRIORIDADE, useSessao } from '../contexto.tsx'
import { api } from '../kit/api.ts'
import { data } from '../kit/formato.ts'
import { Abas, Botao, Campo, Cartao, Dialogo, Tabela, tentar, Topo } from '../kit/ui.tsx'

const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']
const paraHora = (m: number) => (m === 1440 ? '23:59' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`)
// 23:59 vale como fim do dia: o campo de hora não aceita 24:00.
const paraMin = (h: string) => { const [a = 0, b = 0] = h.split(':').map(Number); return a * 60 + b === 1439 ? 1440 : a * 60 + b }

function Prazos() {
  const { base, recarregarBase } = useSessao()
  const [c, setC] = useState(base.config)
  const [feriado, setFeriado] = useState('')
  const semana = (d: number, faixas: Faixa[]) => setC({ ...c, expediente: { ...c.expediente, semana: c.expediente.semana.map((x, i) => (i === d ? faixas : x)) } })
  const feriados = (f: string[]) => setC({ ...c, expediente: { ...c.expediente, feriados: f.sort() } })
  const salvar = () => tentar(async () => { await api('/api/config', 'PUT', { expediente: c.expediente, metas: c.metas, reabrirDias: c.reabrirDias }); await recarregarBase() }, 'Ajustes salvos')
  const horas = (min: number) => String(Math.round((min / 60) * 100) / 100)
  return (
    <>
      <div className="grade g2">
        <Cartao titulo="Expediente"><div className="semana">{DIAS.map((nome, d) => {
          const faixas = c.expediente.semana[d]!
          return (
            <div key={nome}><label className="chave"><input type="checkbox" checked={faixas.length > 0} onChange={(e) => semana(d, e.target.checked ? [{ de: 480, ate: 1080 }] : [])} />{nome}</label>
              <div className="faixas">{faixas.map((f, i) => <span key={i}><input type="time" aria-label={`${nome}, início`} value={paraHora(f.de)} onChange={(e) => semana(d, faixas.map((x, j) => (j === i ? { ...x, de: paraMin(e.target.value) } : x)))} />às<input type="time" aria-label={`${nome}, fim`} value={paraHora(f.ate)} onChange={(e) => semana(d, faixas.map((x, j) => (j === i ? { ...x, ate: paraMin(e.target.value) } : x)))} />
                {faixas.length > 1 && <Botao pequeno tipo="fantasma" aria-label="Tirar faixa" onClick={() => semana(d, faixas.filter((_, j) => j !== i))}>×</Botao>}</span>)}
                {faixas.length === 1 && faixas[0]!.ate - faixas[0]!.de > 120 && <Botao pequeno tipo="fantasma" onClick={() => semana(d, [{ de: faixas[0]!.de, ate: 720 > faixas[0]!.de && 780 < faixas[0]!.ate ? 720 : faixas[0]!.de + 60 }, { de: 720 > faixas[0]!.de && 780 < faixas[0]!.ate ? 780 : faixas[0]!.de + 120, ate: faixas[0]!.ate }])}>Pausa</Botao>}
                {!faixas.length && <span className="mudo">Fechado</span>}</div></div>
          )
        })}</div></Cartao>
        <div className="grade">
          <Cartao titulo="Metas, em horas úteis"><Tabela linhas={PRIORIDADES} chave={(p) => p} colunas={[{ titulo: 'Prioridade', ver: (p) => NOME_PRIORIDADE[p] },
            ...([['Resposta', 'respostaMin'], ['Resolução', 'resolucaoMin']] as const).map(([titulo, k]) => ({ titulo, num: true, ver: (p: (typeof PRIORIDADES)[number]) => <input className="curto" type="number" min={0.05} step="any" aria-label={`${titulo}, ${NOME_PRIORIDADE[p]}`} defaultValue={horas(base.config.metas[p][k])} onChange={(e) => setC({ ...c, metas: { ...c.metas, [p]: { ...c.metas[p], [k]: Math.max(1, Math.round(Number(e.target.value) * 60)) } } })} /> }))]} /></Cartao>
          <Cartao titulo="Feriados"><div className="linha-flex">{c.expediente.feriados.map((f) => <span key={f} className="ficha-data">{data(f)}<button type="button" aria-label={`Tirar ${data(f)}`} onClick={() => feriados(c.expediente.feriados.filter((x) => x !== f))}>×</button></span>)}</div>
            <div className="linha-flex acima"><input type="date" aria-label="Novo feriado" value={feriado} onChange={(e) => setFeriado(e.target.value)} /><Botao disabled={!feriado || c.expediente.feriados.includes(feriado)} onClick={() => { feriados([...c.expediente.feriados, feriado]); setFeriado('') }}>Incluir</Botao></div></Cartao>
          <Cartao titulo="Reabertura"><Campo rotulo="Dias em que a resposta do cliente reabre a conversa">{(i) => <input id={i} type="number" min={0} max={90} value={c.reabrirDias} onChange={(e) => setC({ ...c, reabrirDias: Number(e.target.value) })} />}</Campo></Cartao>
        </div>
      </div>
      <div className="linha-flex"><Botao tipo="primario" disabled={JSON.stringify(c) === JSON.stringify(base.config)} onClick={salvar}>Salvar</Botao></div>
    </>
  )
}

function Equipe() {
  const { base, recarregarBase } = useSessao()
  const gravar = (p: Pessoa, x: Partial<{ disponivel: boolean; capacidade: number; filas: number[] }>) => tentar(async () => { await api(`/api/pessoas/${p.id}`, 'PATCH', { disponivel: !!p.disponivel, capacidade: p.capacidade, filas: p.filas, ...x }); await recarregarBase() })
  return (
    <>
      <Cartao titulo="Pessoas"><Tabela linhas={base.pessoas} chave={(p) => p.id} colunas={[
        { titulo: 'Pessoa', ver: (p) => <span className="linha-flex pessoa"><Avatar nome={p.nome} />{p.nome}</span> },
        { titulo: 'Disponível', ver: (p) => <input type="checkbox" role="switch" aria-label={`${p.nome} disponível`} checked={!!p.disponivel} onChange={(e) => gravar(p, { disponivel: e.target.checked })} /> },
        { titulo: 'Abertas', num: true, ver: (p) => p.carga },
        { titulo: 'Limite', num: true, ver: (p) => <input className="curto" key={p.capacidade} type="number" min={0} max={50} aria-label={`Limite de ${p.nome}`} defaultValue={p.capacidade} onBlur={(e) => { if (Number(e.target.value) !== p.capacidade) void gravar(p, { capacidade: Number(e.target.value) }) }} /> },
        { titulo: 'Filas', ver: (p) => <span className="linha-flex">{base.filas.map((f) => <label key={f.id} className="chave"><input type="checkbox" checked={p.filas.includes(f.id)} onChange={(e) => gravar(p, { filas: e.target.checked ? [...p.filas, f.id] : p.filas.filter((x) => x !== f.id) })} />{f.nome}</label>)}</span> },
      ]} /></Cartao>
      <Cartao titulo="Distribuição automática"><div className="linha-flex">{base.filas.map((f) => <label key={f.id} className="chave"><input type="checkbox" role="switch" checked={!!f.automatica} onChange={(e) => tentar(async () => { await api(`/api/filas/${f.id}`, 'PATCH', { automatica: e.target.checked }); await recarregarBase() })} />{f.nome}</label>)}</div></Cartao>
    </>
  )
}

type Pronta = Base['respostas'][number]
function EditarPronta({ r, aoFechar }: { r: Pronta | null; aoFechar: () => void }) {
  const [f, setF] = useState({ atalho: r?.atalho ?? '', titulo: r?.titulo ?? '', texto: r?.texto ?? '' })
  const agir = async (fn: () => Promise<unknown>, ok: string) => { if (await tentar(fn, ok)) aoFechar() }
  return (
    <Dialogo titulo={r ? 'Editar resposta' : 'Nova resposta'} aoFechar={aoFechar} pe={<>{r && <Botao tipo="perigo" onClick={() => agir(() => api(`/api/respostas/${r.id}`, 'DELETE'), 'Resposta apagada')}>Apagar</Botao>}<Botao tipo="primario" disabled={!f.atalho || !f.titulo.trim() || !f.texto.trim()} onClick={() => agir(() => api(`/api/respostas${r ? `/${r.id}` : ''}`, r ? 'PUT' : 'POST', f), 'Resposta salva')}>Salvar</Botao></>}>
      <div className="grade g3"><Campo rotulo="Atalho">{(i) => <input id={i} maxLength={20} value={f.atalho} onChange={(e) => setF({ ...f, atalho: e.target.value })} />}</Campo><Campo rotulo="Título">{(i) => <input id={i} maxLength={120} value={f.titulo} onChange={(e) => setF({ ...f, titulo: e.target.value })} />}</Campo></div>
      <Campo rotulo="Texto" dica="{{cliente}} {{atendente}} {{saudacao}} {{loja}} {{pedido}} {{pedido.status}} {{pedido.item}}. Reserva: {{pedido|seu pedido}}">{(i) => <textarea id={i} rows={6} value={f.texto} onChange={(e) => setF({ ...f, texto: e.target.value })} />}</Campo>
    </Dialogo>
  )
}
function Textos() {
  const { base, recarregarBase } = useSessao()
  const [edita, setEdita] = useState<Pronta | 'nova' | null>(null)
  const [nome, setNome] = useState('')
  const [cor, setCor] = useState('#3a4fc4')
  const mexer = (fn: () => Promise<unknown>, ok: string) => tentar(async () => { await fn(); await recarregarBase() }, ok)
  return (
    <>
      <Cartao titulo="Respostas prontas" acao={<Botao pequeno onClick={() => setEdita('nova')}>Nova resposta</Botao>}><Tabela linhas={base.respostas} chave={(r) => r.id} aoAbrir={setEdita} colunas={[{ titulo: 'Atalho', ver: (r) => <b>/{r.atalho}</b> }, { titulo: 'Título', ver: (r) => r.titulo }, { titulo: 'Texto', ver: (r) => <span className="mudo">{r.texto}</span> }]} /></Cartao>
      <Cartao titulo="Etiquetas"><div className="linha-flex">{base.etiquetas.map((e) => <span key={e.id} className="etiqueta" style={{ '--c': e.cor } as never}>{e.nome}<button type="button" aria-label={`Apagar ${e.nome}`} onClick={() => mexer(() => api(`/api/etiquetas/${e.id}`, 'DELETE'), 'Etiqueta apagada')}>×</button></span>)}</div>
        <form className="linha-flex acima" onSubmit={async (e) => { e.preventDefault(); if (await mexer(() => api('/api/etiquetas', 'POST', { nome, cor }), 'Etiqueta criada')) setNome('') }}><input aria-label="Nome da etiqueta" placeholder="Nova etiqueta" maxLength={24} value={nome} onChange={(e) => setNome(e.target.value)} /><input type="color" aria-label="Cor" value={cor} onChange={(e) => setCor(e.target.value)} /><Botao type="submit" disabled={!nome.trim()}>Criar</Botao></form></Cartao>
      {edita && <EditarPronta r={edita === 'nova' ? null : edita} aoFechar={() => { setEdita(null); void recarregarBase() }} />}
    </>
  )
}

export function Ajustes() {
  const [aba, setAba] = useState<'prazos' | 'equipe' | 'textos'>('prazos')
  return (
    <>
      <Topo titulo="Ajustes" />
      <Abas itens={[{ id: 'prazos', rotulo: 'Prazos' }, { id: 'equipe', rotulo: 'Equipe' }, { id: 'textos', rotulo: 'Textos e etiquetas' }]} atual={aba} aoTrocar={setAba} />
      {aba === 'prazos' ? <Prazos /> : aba === 'equipe' ? <Equipe /> : <Textos />}
    </>
  )
}

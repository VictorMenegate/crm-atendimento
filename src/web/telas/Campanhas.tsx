import { useEffect, useState } from 'react'
import { CANAIS, type CanalId } from '../../core/canais.ts'
import type { Filtro, Motivo } from '../../core/segmento.ts'
import type { Campanha, Exclusoes, Previa } from '../../server/rotas/campanhas.ts'
import { diaRelativo, useAoPulsar, useSessao } from '../contexto.tsx'
import { api, useDados } from '../kit/api.ts'
import { centavos, dinheiro, pct } from '../kit/formato.ts'
import { Botao, Campo, Cartao, Dialogo, Estado, Selo, tentar, Topo, Vazio } from '../kit/ui.tsx'

const MOTIVO: Record<Motivo, string> = { saiu: 'Pediram para sair', sem_email: 'Sem e-mail', em_atendimento: 'Em atendimento', recente: 'Receberam há menos de 7 dias' }
const UFS = ['BA', 'DF', 'ES', 'GO', 'MG', 'PE', 'PR', 'RJ', 'RS', 'SC', 'SP']

function descrever(f: Filtro): string {
  const p = [f.categoria && `compraram ${f.categoria}`, f.canal && `pelo canal ${CANAIS[f.canal].nome}`, f.uf && `de ${f.uf}`, f.gastoMin && `gastaram ${dinheiro(f.gastoMin)} ou mais`, f.semComprarHa && `sem comprar há ${f.semComprarHa} dias`, f.comprouEm && `compraram nos últimos ${f.comprouEm} dias`].filter(Boolean).join(', ')
  return p ? p[0]!.toUpperCase() + p.slice(1) : 'Toda a base'
}
/** Quem recebe e quem ficou de fora, na mesma escala. */
function Publico({ recebem, exclusoes, enviada }: { recebem: number; exclusoes: Exclusoes; enviada?: boolean }) {
  const fora = (Object.keys(MOTIVO) as Motivo[]).filter((m) => exclusoes[m]).map((m) => [m, exclusoes[m]!] as const)
  if (!recebem && !fora.length) return <Vazio>Ninguém nesse filtro</Vazio>
  return (
    <div className="publico"><div className="barra-publico" aria-hidden="true"><i className="recebe" style={{ flexGrow: recebem }} />{fora.map(([m, n]) => <i key={m} className={`fora m-${m}`} style={{ flexGrow: n }} />)}</div>
      <ul><li><i className="recebe" /><b>{recebem}</b> {enviada ? (recebem === 1 ? 'recebeu' : 'receberam') : recebem === 1 ? 'recebe' : 'recebem'}</li>{fora.map(([m, n]) => <li key={m}><i className={`fora m-${m}`} /><b>{n}</b> {MOTIVO[m]}</li>)}</ul></div>
  )
}

function Editor({ campanha, aoFechar }: { campanha: Campanha | null; aoFechar: () => void }) {
  const { base } = useSessao()
  const [nome, setNome] = useState(campanha?.nome ?? '')
  const [texto, setTexto] = useState(campanha?.texto ?? 'Oi, {{cliente}}! ')
  const f = campanha?.filtro ?? {}
  const [t, setT] = useState({ canal: f.canal ?? '', uf: f.uf ?? '', categoria: f.categoria ?? '', gasto: f.gastoMin ? String(f.gastoMin / 100).replace('.', ',') : '', sem: String(f.semComprarHa ?? ''), ate: String(f.comprouEm ?? '') })
  const [previa, setPrevia] = useState<{ chave: string; dados?: Previa; erro?: string } | null>(null)
  const [confirma, setConfirma] = useState(false)
  const gasto = t.gasto ? centavos(t.gasto) : null
  const filtro: Filtro = {
    ...(t.canal ? { canal: t.canal as CanalId } : {}), ...(t.uf ? { uf: t.uf } : {}), ...(t.categoria ? { categoria: t.categoria } : {}),
    ...(gasto ? { gastoMin: gasto } : {}), ...(Number(t.sem) ? { semComprarHa: Number(t.sem) } : {}), ...(Number(t.ate) ? { comprouEm: Number(t.ate) } : {}),
  }
  const chave = JSON.stringify({ texto, filtro })
  useEffect(() => {
    let vale = true
    const espera = setTimeout(async () => {
      try { const dados = await api<Previa>('/api/campanhas/previa', 'POST', JSON.parse(chave)); if (vale) setPrevia({ chave, dados }) } catch (e) { if (vale) setPrevia({ chave, erro: (e as Error).message }) }
    }, 250)
    return () => { vale = false; clearTimeout(espera) }
  }, [chave])
  const p = previa?.dados
  const emDia = previa?.chave === chave
  const gravar = async () => campanha ? (await api(`/api/campanhas/${campanha.id}`, 'PUT', { nome, texto, filtro }), campanha.id) : (await api<{ id: number }>('/api/campanhas', 'POST', { nome, texto, filtro })).id
  const salvar = async () => { if (await tentar(gravar, 'Rascunho salvo')) aoFechar() }
  const enviar = async () => { await tentar(async () => { const id = await gravar(); await api(`/api/campanhas/${id}/enviar`, 'POST', { esperados: p!.recebem.length }) }, 'Campanha enviada'); aoFechar() }
  const falta = !nome.trim() || !texto.trim()
  const muda = (k: keyof typeof t) => (e: { target: { value: string } }) => { setConfirma(false); setT({ ...t, [k]: e.target.value }) }
  return (
    <Dialogo largo titulo={campanha ? 'Editar campanha' : 'Nova campanha'} aoFechar={aoFechar} pe={confirma
      ? <><Botao onClick={() => setConfirma(false)}>Voltar</Botao><Botao tipo="primario" disabled={!emDia || !p?.recebem.length} onClick={enviar}>Enviar para {p?.recebem.length}</Botao></>
      : <><Botao disabled={falta} onClick={salvar}>Salvar rascunho</Botao><Botao tipo="primario" disabled={falta || !emDia || !p?.recebem.length} onClick={() => setConfirma(true)}>Enviar</Botao></>}>
      <div className="grade g2">
        <div className="grade"><Campo rotulo="Nome">{(i) => <input id={i} maxLength={120} value={nome} onChange={(e) => setNome(e.target.value)} />}</Campo>
          <Campo rotulo="Mensagem" dica="Variáveis: {{cliente}} e {{loja}}">{(i) => <textarea id={i} rows={5} maxLength={2000} value={texto} onChange={(e) => { setConfirma(false); setTexto(e.target.value) }} />}</Campo></div>
        <div className="grade filtros">
          <Campo rotulo="Comprou">{(i) => <select id={i} value={t.categoria} onChange={muda('categoria')}><option value="">Qualquer coisa</option>{base.categorias.map((c) => <option key={c}>{c}</option>)}</select>}</Campo>
          <Campo rotulo="Canal">{(i) => <select id={i} value={t.canal} onChange={muda('canal')}><option value="">Todos</option>{Object.values(CANAIS).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select>}</Campo>
          <Campo rotulo="Estado">{(i) => <select id={i} value={t.uf} onChange={muda('uf')}><option value="">Todos</option>{UFS.map((u) => <option key={u}>{u}</option>)}</select>}</Campo>
          <Campo rotulo="Gastou ao menos (R$)">{(i) => <input id={i} inputMode="decimal" aria-invalid={t.gasto !== '' && gasto === null} value={t.gasto} onChange={muda('gasto')} />}</Campo>
          <Campo rotulo="Sem comprar há (dias)">{(i) => <input id={i} type="number" min={1} max={3650} value={t.sem} onChange={muda('sem')} />}</Campo>
          <Campo rotulo="Comprou em até (dias)">{(i) => <input id={i} type="number" min={1} max={3650} value={t.ate} onChange={muda('ate')} />}</Campo></div>
      </div>
      {previa?.erro ? <p className="erro">{previa.erro}</p> : p && <><Publico recebem={p.recebem.length} exclusoes={p.exclusoes} />{p.exemplo && <blockquote className="exemplo">{p.exemplo}</blockquote>}</>}
    </Dialogo>
  )
}

export function Campanhas() {
  const lista = useDados<Campanha[]>('/api/campanhas')
  const [edita, setEdita] = useState<Campanha | 'nova' | null>(null)
  useAoPulsar(lista.recarregar)
  const apagar = async (c: Campanha) => { await tentar(() => api(`/api/campanhas/${c.id}`, 'DELETE'), 'Rascunho apagado'); await lista.recarregar() }
  return (
    <>
      <Topo titulo="Campanhas"><Botao tipo="primario" onClick={() => setEdita('nova')}>Nova campanha</Botao></Topo>
      <Estado {...lista}>{lista.dados?.map((c) => (
        <Cartao key={c.id} className="campanha" titulo={c.nome} acao={c.enviadaEm ? <span className="mudo">Enviada {diaRelativo(c.enviadaEm)}</span> : <span className="linha-flex"><Selo tom="aviso">Rascunho</Selo><Botao pequeno tipo="perigo" onClick={() => apagar(c)}>Apagar</Botao><Botao pequeno onClick={() => setEdita(c)}>Editar e enviar</Botao></span>}>
          <div className="grade g2"><div><p className="mudo">{descrever(c.filtro)}</p><blockquote className="exemplo">{c.texto}</blockquote></div>
            {c.enviadaEm ? <div><Publico enviada recebem={c.enviados} exclusoes={c.exclusoes} /><p className="retorno"><b>{c.respostas}</b> {c.respostas === 1 ? 'resposta' : 'respostas'} ({pct(c.enviados ? c.respostas / c.enviados : 0, 0)}), sendo <b>{c.saidas}</b> {c.saidas === 1 ? 'pedido' : 'pedidos'} de saída</p></div> : <PublicoAtual filtro={c.filtro} />}</div>
        </Cartao>))}{lista.dados?.length === 0 && <Vazio>Nenhuma campanha</Vazio>}</Estado>
      {edita && <Editor campanha={edita === 'nova' ? null : edita} aoFechar={() => { setEdita(null); void lista.recarregar() }} />}
    </>
  )
}
function PublicoAtual({ filtro }: { filtro: Filtro }) {
  const [p, setP] = useState<Previa | null>(null)
  const chave = JSON.stringify(filtro)
  useEffect(() => { void tentar(async () => setP(await api('/api/campanhas/previa', 'POST', { texto: '', filtro: JSON.parse(chave) }))) }, [chave])
  return p && <Publico recebem={p.recebem.length} exclusoes={p.exclusoes} />
}

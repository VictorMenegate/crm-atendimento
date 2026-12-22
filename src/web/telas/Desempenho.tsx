import { useState } from 'react'
import { CANAIS, type CanalId } from '../../core/canais.ts'
import type { Desempenho as Dados, Medida } from '../../server/rotas/desempenho.ts'
import { Avatar, IconeCanal } from '../comum.tsx'
import { duracao, useSessao } from '../contexto.tsx'
import { useDados } from '../kit/api.ts'
import { data, numero, pct } from '../kit/formato.ts'
import { Linhas } from '../kit/graficos.tsx'
import { Abas, Cartao, Estado, Numeros, Topo, type Tom } from '../kit/ui.tsx'

const tomDe = (f: number | null): Tom => (f === null ? 'neutro' : f >= 0.9 ? 'bom' : f >= 0.75 ? 'aviso' : 'ruim')
const PASSOS = [5, 10, 15, 30, 60, 120, 240]

/** Mediana e p90 ligados: haste curta é ritmo constante; longa, dias muito diferentes. */
function Haste({ m, max }: { m: Medida; max: number }) {
  if (m.mediana === null || m.p90 === null) return <div className="haste vazia">Sem respostas</div>
  const x = (v: number) => `${(v / max) * 100}%`
  return <div className="haste" role="img" aria-label={`Mediana ${duracao(m.mediana)}, p90 ${duracao(m.p90)}`}><i style={{ left: x(m.mediana), width: x(m.p90 - m.mediana) }} /><b style={{ left: x(m.mediana) }} /><u style={{ left: x(m.p90) }} /></div>
}

export function Desempenho() {
  const { base } = useSessao()
  const [dias, setDias] = useState<'7' | '30' | '90'>('30')
  const dados = useDados<Dados>(`/api/desempenho?dias=${dias}`)
  const d = dados.dados
  const max = Math.max(60_000, ...(d ? [...d.pessoas, ...d.canais].map((p) => p.p90 ?? 0) : [])) * 1.08
  const passo = (PASSOS.find((p) => max / (p * 60_000) <= 6) ?? 480) * 60_000
  const marcas = Array.from({ length: Math.floor(max / passo) + 1 }, (_, i) => i * passo)
  const meta = base.config.metas.normal.respostaMin * 60_000
  const cel = (m: Medida) => <><span>{m.mediana === null ? '' : duracao(m.mediana)}</span><span>{m.p90 === null ? '' : duracao(m.p90)}</span><span className={`tom-${tomDe(m.noPrazo)}`}>{m.noPrazo === null ? '' : pct(m.noPrazo, 0)}</span><span className="mudo">{m.n}</span></>
  return (
    <>
      <Topo titulo="Desempenho"><Abas itens={[{ id: '7', rotulo: '7 dias' }, { id: '30', rotulo: '30 dias' }, { id: '90', rotulo: '90 dias' }]} atual={dias} aoTrocar={setDias} /></Topo>
      <Estado {...dados}>{d && <>
        <Numeros itens={[
          { rotulo: 'Resposta mediana', valor: d.geral.mediana === null ? 'Sem dado' : duracao(d.geral.mediana) }, { rotulo: '90% em até', valor: d.geral.p90 === null ? 'Sem dado' : duracao(d.geral.p90) },
          { rotulo: 'Respostas no prazo', valor: d.geral.noPrazo === null ? 'Sem dado' : pct(d.geral.noPrazo, 0) }, { rotulo: 'Conversas', valor: numero(d.recebidas), nota: `${numero(d.resolvidas)} resolvidas` },
        ]} />
        <Cartao titulo="Tempo de resposta" acao={<span className="legenda"><i className="pt" />mediana<i className="fim" />p90<i className="meta" />meta normal</span>}>
          <div className="rolagem"><div className="hastes">
            <div className="cab"><span /><div className="regua">{marcas.map((m) => <small key={m} style={{ left: `${(m / max) * 100}%` }}>{m === 0 ? '0' : duracao(m)}</small>)}</div><span>Mediana</span><span>p90</span><span>No prazo</span><span>Respostas</span></div>
            <div className="corpo-hastes">
              {d.pessoas.map((p) => <div className="cab" key={p.pessoaId}><span className="linha-flex"><Avatar nome={p.nome} />{p.nome}</span><div className="pista">{marcas.map((m) => <s key={m} style={{ left: `${(m / max) * 100}%` }} />)}{meta < max && <em style={{ left: `${(meta / max) * 100}%` }} />}<Haste m={p} max={max} /></div>{cel(p)}</div>)}
              <hr />
              {d.canais.map((c) => <div className="cab" key={c.canal}><span className="linha-flex"><IconeCanal canal={c.canal as CanalId} />{CANAIS[c.canal as CanalId].nome}</span><div className="pista">{marcas.map((m) => <s key={m} style={{ left: `${(m / max) * 100}%` }} />)}{meta < max && <em style={{ left: `${(meta / max) * 100}%` }} />}<Haste m={c} max={max} /></div>{cel(c)}</div>)}
            </div></div></div>
        </Cartao>
        <Cartao titulo="Conversas novas por dia"><Linhas rotulos={d.dias.map((x) => data(x.dia).slice(0, 5))} series={[{ nome: 'Conversas', valores: d.dias.map((x) => x.recebidas) }]} formato={numero} altura={170} area /></Cartao>
      </>}</Estado>
    </>
  )
}

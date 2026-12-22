import { useState } from 'react'
import { CANAIS } from '../../core/canais.ts'
import type { Ficha as Dados, Marcacao } from '../../server/rotas/clientes.ts'
import { Avatar, IconeCanal } from '../comum.tsx'
import { duracao } from '../contexto.tsx'
import { api, useDados } from '../kit/api.ts'
import { dinheiro } from '../kit/formato.ts'
import { Botao, Campo, Cartao, Dialogo, Estado, Numeros, Selo, tentar } from '../kit/ui.tsx'
import { NovoNegocio } from './Funil.tsx'

const RAIAS: [string, Marcacao['tipo'][]][] = [['Conversas', ['conversa']], ['Pedidos', ['pedido']], ['Negócios', ['negocio']], ['Campanhas', ['campanha', 'saida']]]
const DIA = 86_400_000
const mes = new Intl.DateTimeFormat('pt-BR', { month: 'short' })
const completa = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })

function LinhaDaVida({ marcos }: { marcos: Marcacao[] }) {
  const fim = Date.now()
  const inicio = Math.min(marcos.at(-1)?.em ?? fim, fim - 60 * DIA) - 5 * DIA
  const x = (t: number) => ((t - inicio) / (fim - inicio)) * 100
  const meses: number[] = []
  for (const d = new Date(inicio); ;) { d.setMonth(d.getMonth() + 1, 1); d.setHours(0, 0, 0, 0); if (d.getTime() >= fim) break; meses.push(d.getTime()) }
  return (
    <div className="vida" role="img" aria-label="Linha do tempo por tipo">
      {RAIAS.map(([nome, tipos]) => <div key={nome} className="raia"><span>{nome}</span><div>{meses.map((m) => <i key={m} className="mes" style={{ left: `${x(m)}%` }} />)}
        {marcos.filter((m) => tipos.includes(m.tipo)).map((m, i) => <b key={i} className={`ponto t-${m.tipo}`} style={{ left: `${x(m.em)}%` }} title={`${completa.format(m.em)}: ${m.titulo}`} />)}</div></div>)}
      <div className="raia escala"><span /><div>{meses.map((m, i) => i % Math.ceil(meses.length / 6) === 0 && <small key={m} style={{ left: `${x(m)}%` }}>{mes.format(m).replace('.', '')}</small>)}</div></div>
    </div>
  )
}

function Editar({ c, aoFechar }: { c: Dados['cliente']; aoFechar: () => void }) {
  const [f, setF] = useState({ nome: c.nome, email: c.email ?? '', telefone: c.telefone ?? '', cidade: c.cidade, uf: c.uf, recebe: c.saiuEm === null })
  const salvar = async () => { if (await tentar(() => api(`/api/clientes/${c.id}`, 'PATCH', f), 'Salvo')) aoFechar() }
  const campo = (rotulo: string, k: 'nome' | 'email' | 'telefone' | 'cidade' | 'uf') => <Campo rotulo={rotulo}>{(i) => <input id={i} value={f[k]} maxLength={k === 'uf' ? 2 : 120} onChange={(e) => setF({ ...f, [k]: e.target.value })} />}</Campo>
  return (
    <Dialogo titulo="Editar cliente" aoFechar={aoFechar} pe={<Botao tipo="primario" disabled={!f.nome.trim()} onClick={salvar}>Salvar</Botao>}>
      {campo('Nome', 'nome')}<div className="grade g3">{campo('E-mail', 'email')}{campo('Telefone', 'telefone')}{campo('Cidade', 'cidade')}{campo('UF', 'uf')}</div>
      <label className="chave"><input type="checkbox" role="switch" checked={f.recebe} onChange={(e) => setF({ ...f, recebe: e.target.checked })} />Recebe campanhas</label>
    </Dialogo>
  )
}

export function Ficha({ id }: { id: number }) {
  const dados = useDados<Dados>(`/api/clientes/${id}`)
  const [dialogo, setDialogo] = useState<'editar' | 'negocio' | null>(null)
  const f = dados.dados
  const fechar = () => { setDialogo(null); void dados.recarregar() }
  return (
    <Estado {...dados}>{f && <>
      <header className="topo cabeca-ficha"><div className="linha-flex"><Avatar nome={f.cliente.nome} /><div><h1>{f.cliente.nome}</h1><p>{[[f.cliente.cidade, f.cliente.uf].filter(Boolean).join(', '), f.cliente.email, f.cliente.telefone].filter(Boolean).join(' · ')}</p></div></div>
        <div className="acoes"><Botao onClick={() => setDialogo('editar')}>Editar</Botao><Botao tipo="primario" onClick={() => setDialogo('negocio')}>Novo negócio</Botao></div></header>
      <Numeros itens={[
        { rotulo: 'Comprou', valor: dinheiro(f.cliente.gasto), nota: `${f.cliente.pedidos} ${f.cliente.pedidos === 1 ? 'pedido' : 'pedidos'}` },
        { rotulo: 'Última compra', valor: f.cliente.ultimaCompra ? `${Math.floor((Date.now() - f.cliente.ultimaCompra) / DIA)} dias` : 'Nunca' },
        { rotulo: 'Espera típica', valor: f.respostaMediana === null ? 'Sem dado' : duracao(f.respostaMediana), nota: 'mediana, em horas úteis' },
        { rotulo: 'Campanhas', valor: f.cliente.saiuEm ? 'Saiu' : f.cliente.email ? 'Recebe' : 'Sem e-mail' },
      ]} />
      <Cartao titulo="Linha da vida" acao={<span className="linha-flex">{f.identidades.map((i) => <span key={i.canal} className="identidade"><IconeCanal canal={i.canal} />{CANAIS[i.canal].nome}</span>)}</span>}><LinhaDaVida marcos={f.marcos} /></Cartao>
      <Cartao titulo="História"><ol className="historia">{f.marcos.map((m, i) => (
        <li key={i}><time>{completa.format(m.em)}</time><i className={`ponto t-${m.tipo}`} /><div>{m.conversaId ? <a href={`#/conversa/${m.conversaId}`}>{m.titulo}</a> : <span>{m.titulo}</span>}{m.detalhe && <Selo tom={m.detalhe === 'aberta' ? 'destaque' : 'neutro'}>{m.detalhe}</Selo>}</div></li>))}</ol></Cartao>
      {dialogo === 'editar' && <Editar c={f.cliente} aoFechar={fechar} />}
      {dialogo === 'negocio' && <NovoNegocio cliente={f.cliente} aoFechar={fechar} />}
    </>}</Estado>
  )
}

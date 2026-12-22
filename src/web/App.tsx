import { useCallback, useEffect, useState } from 'react'
import type { Base } from '../server/rotas/ajustes.ts'
import type { Visao } from '../server/rotas/caixa.ts'
import { Avatar } from './comum.tsx'
import { Contexto, momento } from './contexto.tsx'
import { api, useDados } from './kit/api.ts'
import { useRota } from './kit/rota.ts'
import { Casca, Estado, tentar, Vazio } from './kit/ui.tsx'
import { Ajustes } from './telas/Ajustes.tsx'
import { Automacoes } from './telas/Automacoes.tsx'
import { Caixa } from './telas/Caixa.tsx'
import { Campanhas } from './telas/Campanhas.tsx'
import { Clientes } from './telas/Clientes.tsx'
import { Desempenho } from './telas/Desempenho.tsx'
import { Ficha } from './telas/Ficha.tsx'
import { Funil } from './telas/Funil.tsx'

const BATIDA = 4000
const guardado = () => { try { return Number(localStorage.getItem('eu')) || 1 } catch { return 1 } }

export function App() {
  const { partes } = useRota()
  const base = useDados<Base>('/api/base')
  const [eu, trocar] = useState(guardado)
  const [pulso, setPulso] = useState(0)
  const contas = useDados<{ contas: Record<Visao, number> }>(`/api/caixa?eu=${eu}&visao=minhas`)
  const { recarregar } = base
  const setEu = (id: number) => { trocar(id); try { localStorage.setItem('eu', String(id)) } catch { /* sem armazenamento, vale só nesta aba */ } }
  const recarregarContas = contas.recarregar

  const bater = useCallback(async () => {
    if (document.hidden) return
    try { await api('/api/batida', 'POST'); await Promise.all([recarregar(), recarregarContas()]); setPulso((p) => p + 1) } catch { /* a próxima batida tenta de novo */ }
  }, [recarregar, recarregarContas])
  useEffect(() => { const t = setInterval(() => void bater(), BATIDA); return () => clearInterval(t) }, [bater])

  if (!base.dados) return <main><Estado {...base}>{null}</Estado></main>
  const b = base.dados
  const pessoa = b.pessoas.find((p) => p.id === eu) ?? b.pessoas[0]!
  const presenca = () => tentar(async () => {
    await api(`/api/pessoas/${pessoa.id}`, 'PATCH', { disponivel: !pessoa.disponivel, capacidade: pessoa.capacidade, filas: pessoa.filas })
    await recarregar()
  })
  const [tela = '', id] = partes
  return (
    <Contexto value={{ base: b, recarregarBase: recarregar, eu: pessoa.id, setEu, pulso }}>
      <Casca nome="Atendimento" itens={[
        { para: '/', rotulo: 'Caixa', conta: contas.dados?.contas.minhas, tambem: '/conversa' }, { para: '/funil', rotulo: 'Funil' }, { para: '/clientes', rotulo: 'Clientes' },
        { para: '/campanhas', rotulo: 'Campanhas' }, { para: '/automacoes', rotulo: 'Automações' }, { para: '/desempenho', rotulo: 'Desempenho' }, { para: '/ajustes', rotulo: 'Ajustes' },
      ]} rodape={
        <div className="sessao">
          <p className={b.aberto ? 'expediente aberto' : 'expediente'}>{b.aberto ? 'Expediente aberto' : b.abreEm ? `Fechado, abre ${momento(b.abreEm)}` : 'Fechado'}</p>
          <div className="quem"><Avatar nome={pessoa.nome} />
            <select aria-label="Você" value={pessoa.id} onChange={(e) => setEu(Number(e.target.value))}>{b.pessoas.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}</select></div>
          <label className="chave"><input type="checkbox" role="switch" checked={!!pessoa.disponivel} onChange={presenca} />{pessoa.disponivel ? 'Disponível' : 'Ausente'}</label>
        </div>
      }>
        {tela === '' || tela === 'conversa' ? <Caixa id={id ? Number(id) : null} />
          : tela === 'funil' ? <Funil />
          : tela === 'clientes' ? (id ? <Ficha key={id} id={Number(id)} /> : <Clientes />)
          : tela === 'campanhas' ? <Campanhas />
          : tela === 'automacoes' ? <Automacoes />
          : tela === 'desempenho' ? <Desempenho />
          : tela === 'ajustes' ? <Ajustes />
          : <><h1>Página não encontrada</h1><Vazio><a href="#/">Voltar para a caixa</a></Vazio></>}
      </Casca>
    </Contexto>
  )
}

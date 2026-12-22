import { useState } from 'react'
import type { ClienteNaLista } from '../../server/rotas/clientes.ts'
import { useDados } from '../kit/api.ts'
import { oDia } from '../contexto.tsx'
import { dinheiro } from '../kit/formato.ts'
import { ir } from '../kit/rota.ts'
import { Cartao, Estado, Selo, Tabela, Topo } from '../kit/ui.tsx'

export function Clientes() {
  const [busca, setBusca] = useState('')
  const lista = useDados<ClienteNaLista[]>(`/api/clientes?q=${encodeURIComponent(busca)}`)
  return (
    <>
      <Topo titulo="Clientes"><input type="search" aria-label="Buscar" placeholder="Nome, e-mail ou cidade" value={busca} onChange={(e) => setBusca(e.target.value)} /></Topo>
      <Cartao><Estado {...lista}><Tabela linhas={lista.dados ?? []} chave={(c) => c.id} aoAbrir={(c) => ir(`/clientes/${c.id}`)} vazio="Nenhum cliente" colunas={[
        { titulo: 'Cliente', ver: (c) => <>{c.nome}<small>{c.email ?? 'Só pelo Mercadão'}</small></> }, { titulo: 'Cidade', ver: (c) => [c.cidade, c.uf].filter(Boolean).join(', ') },
        { titulo: '', ver: (c) => <>{c.abertas > 0 && <Selo tom="destaque">Em atendimento</Selo>} {c.saiuEm && <Selo>Saiu das campanhas</Selo>}</> },
        { titulo: 'Última compra', ver: (c) => (c.ultimaCompra ? oDia(c.ultimaCompra) : '') }, { titulo: 'Pedidos', num: true, ver: (c) => c.pedidos }, { titulo: 'Total', num: true, ver: (c) => dinheiro(c.gasto) },
      ]} /></Estado></Cartao>
    </>
  )
}

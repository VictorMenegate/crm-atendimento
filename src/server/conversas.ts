import { executar, type Gatilho, type Passo, type Regra, type Situacao } from '../core/automacao.ts'
import { CANAIS, vetoDoCanal, type CanalId } from '../core/canais.ts'
import { falaDoCliente } from '../core/cliente-simulado.ts'
import { escolher, type Atendente } from '../core/distribuicao.ts'
import { aberto, horaLocal } from '../core/expediente.ts'
import { calcularSla, type Marco, type Prioridade, type Sla, type Status } from '../core/sla.ts'
import { pediuParaSair, preencher, primeiroNome, saudacao, type Variaveis } from '../core/texto.ts'
import { lerConfig, type Config } from './config.ts'
import type { Db } from './db.ts'
import { ErroDeRegra } from './erros.ts'

export interface Conversa {
  id: number; cliente_id: number; canal: CanalId; assunto: string; status: Status; prioridade: Prioridade
  fila_id: number; pessoa_id: number | null; pedido_id: number | null; campanha_id: number | null; criada_em: number; mudou_em: number; risco_avisado: number; simular: number
}
export type TipoLinha = 'cliente' | 'equipe' | 'robo' | 'nota' | 'aberta' | 'aguardando' | 'resolvida' | 'sistema'

export function acharConversa(db: Db, id: number): Conversa {
  const c = db.get<Conversa>('SELECT * FROM conversa WHERE id = ?', id)
  if (!c) throw new ErroDeRegra('Conversa não encontrada', 404)
  return c
}
export function nomeDaPessoa(db: Db, id: number): string {
  const p = db.get<{ nome: string }>('SELECT nome FROM pessoa WHERE id = ?', id)
  if (!p) throw new ErroDeRegra('Pessoa não encontrada', 404)
  return p.nome
}
export function anotar(db: Db, conversaId: number, tipo: TipoLinha, texto: string, em: number, pessoaId: number | null = null, externoId: string | null = null) {
  const { id } = db.run('INSERT INTO linha (conversa_id, tipo, texto, em, pessoa_id, externo_id) VALUES (?,?,?,?,?,?)', conversaId, tipo, texto, em, pessoaId, externoId)
  db.run('UPDATE conversa SET mudou_em = ? WHERE id = ?', em, conversaId)
  return id
}

const MARCOS = `SELECT l.conversa_id, l.tipo, l.em, l.pessoa_id AS pessoaId FROM linha l JOIN conversa c ON c.id = l.conversa_id
  WHERE l.tipo IN ('cliente','equipe','aberta','aguardando','resolvida')`
export function slaDasConversas(db: Db, cfg: Config, conversas: Pick<Conversa, 'id' | 'prioridade'>[], agora: number): Map<number, Sla> {
  const ids = new Map(conversas.map((c) => [c.id, [] as Marco[]]))
  const linhas = conversas.length === 1
    ? db.all<Marco & { conversa_id: number }>(`${MARCOS} AND c.id = ? ORDER BY l.em, l.id`, conversas[0]!.id)
    : db.all<Marco & { conversa_id: number }>(`${MARCOS} ORDER BY l.em, l.id`)
  for (const l of linhas) ids.get(l.conversa_id)?.push(l)
  return new Map(conversas.map((c) => [c.id, calcularSla(ids.get(c.id)!, cfg.metas[c.prioridade], cfg.expediente, agora)]))
}

export function lerRegras(db: Db): Regra[] {
  return db.all<{ id: number; nome: string; ativa: number; definicao: string }>('SELECT * FROM regra ORDER BY id')
    .map((r) => ({ id: r.id, nome: r.nome, ativa: r.ativa === 1, ...(JSON.parse(r.definicao) as Pick<Regra, 'gatilho' | 'condicoes' | 'acoes'>) }))
}
export function situacaoDe(db: Db, c: Conversa, cfg: Config, agora: number): Situacao {
  return {
    canal: c.canal, prioridade: c.prioridade, status: c.status, filaId: c.fila_id, pessoaId: c.pessoa_id,
    etiquetas: db.all<{ id: number }>('SELECT etiqueta_id AS id FROM conversa_etiqueta WHERE conversa_id = ?', c.id).map((e) => e.id),
    texto: db.get<{ texto: string }>("SELECT texto FROM linha WHERE conversa_id = ? AND tipo = 'cliente' ORDER BY id DESC LIMIT 1", c.id)?.texto ?? '',
    aberto: aberto(cfg.expediente, agora),
  }
}
export function descansos(db: Db, conversaId: number): Record<number, number> {
  return Object.fromEntries(db.all<{ id: number; em: number }>('SELECT regra_id AS id, MAX(em) AS em FROM execucao WHERE conversa_id = ? AND respondeu = 1 GROUP BY regra_id', conversaId).map((l) => [l.id, l.em]))
}

export function variaveisDe(db: Db, c: Conversa, cfg: Config, agora: number): Variaveis {
  const cliente = db.get<{ nome: string }>('SELECT nome FROM cliente WHERE id = ?', c.cliente_id)!
  const pedido = db.get<{ numero: string; status: string; item: string }>(
    'SELECT numero, status, item FROM pedido WHERE cliente_id = ? ORDER BY id = ? DESC, em DESC LIMIT 1', c.cliente_id, c.pedido_id ?? 0)
  return {
    cliente: primeiroNome(cliente.nome), saudacao: saudacao(horaLocal(cfg.expediente, agora)), loja: cfg.loja, assunto: c.assunto,
    pedido: pedido?.numero, 'pedido.status': pedido?.status.toLowerCase(), 'pedido.item': pedido?.item,
  }
}

/** Entrega a conversa sem dono a alguém da fila, se a fila distribui sozinha e há vaga. */
export function distribuir(db: Db, id: number, agora: number, exceto?: number | null) {
  const c = acharConversa(db, id)
  if (c.pessoa_id !== null || c.status === 'resolvida') return
  if (!db.get('SELECT 1 FROM fila WHERE id = ? AND automatica = 1', c.fila_id)) return
  const equipe = db.all<Omit<Atendente, 'disponivel'> & { disponivel: number }>(`SELECT p.id, p.disponivel, p.capacidade, p.ultima_em AS ultimaEm,
    (SELECT COUNT(*) FROM conversa x WHERE x.pessoa_id = p.id AND x.status = 'aberta') AS carga
    FROM pessoa p JOIN fila_pessoa f ON f.pessoa_id = p.id WHERE f.fila_id = ?`, c.fila_id)
  const eleito = escolher(equipe.map((p) => ({ ...p, disponivel: p.disponivel === 1 })), exceto)
  if (eleito !== null) atribuir(db, id, eleito, agora, `Distribuída para ${nomeDaPessoa(db, eleito)}`)
}
export function atribuir(db: Db, id: number, pessoaId: number, agora: number, texto: string, por: number | null = null) {
  db.run('UPDATE conversa SET pessoa_id = ? WHERE id = ?', pessoaId, id)
  db.run('UPDATE pessoa SET ultima_em = ? WHERE id = ?', agora, pessoaId)
  anotar(db, id, 'sistema', texto, agora, por)
}

const NOMES_STATUS: Record<Status, string> = { aberta: 'Reaberta', aguardando: 'Aguardando cliente', resolvida: 'Resolvida' }
/** Muda o estado e grava o marco. Não dispara automação: quem chama decide. */
export function gravarStatus(db: Db, id: number, status: Status, agora: number, por: number | null, texto = NOMES_STATUS[status]) {
  db.run('UPDATE conversa SET status = ? WHERE id = ?', status, id)
  if (status === 'resolvida') db.run('DELETE FROM agenda WHERE conversa_id = ?', id)
  anotar(db, id, status, texto, agora, por)
}

/** Roda as automações para um evento e grava os efeitos. A cascata inteira já vem resolvida do core. */
export function disparar(db: Db, id: number, evento: Gatilho, agora: number): Passo[] {
  const cfg = lerConfig(db)
  const c = acharConversa(db, id)
  const regras = lerRegras(db)
  const { efeitos, passos } = executar(regras, situacaoDe(db, c, cfg, agora), evento, { agora, respondeuEm: descansos(db, id) })
  const nome = new Map(regras.map((r) => [r.id, r.nome]))
  const responderam = new Set<number>()
  for (const { regraId, acao: a } of efeitos) {
    const marca = `“${nome.get(regraId)}”`
    const alvo = Number(a.valor)
    if (a.tipo === 'etiquetar') db.run('INSERT OR IGNORE INTO conversa_etiqueta (conversa_id, etiqueta_id) SELECT ?, id FROM etiqueta WHERE id = ?', id, alvo)
    else if (a.tipo === 'desetiquetar') db.run('DELETE FROM conversa_etiqueta WHERE conversa_id = ? AND etiqueta_id = ?', id, alvo)
    else if (a.tipo === 'prioridade') { db.run('UPDATE conversa SET prioridade = ? WHERE id = ?', a.valor, id); anotar(db, id, 'sistema', `Prioridade ${a.valor}, por ${marca}`, agora) }
    else if (a.tipo === 'fila') {
      db.run('UPDATE conversa SET fila_id = ?, pessoa_id = NULL WHERE id = ?', alvo, id)
      anotar(db, id, 'sistema', `Fila ${db.get<{ nome: string }>('SELECT nome FROM fila WHERE id = ?', alvo)!.nome}, por ${marca}`, agora)
    } else if (a.tipo === 'atribuir') atribuir(db, id, alvo, agora, `Atribuída a ${nomeDaPessoa(db, alvo)}, por ${marca}`)
    else if (a.tipo === 'nota') anotar(db, id, 'nota', a.valor, agora)
    else if (a.tipo === 'status') gravarStatus(db, id, a.valor as Status, agora, null, `${NOMES_STATUS[a.valor as Status]}, por ${marca}`)
    else {
      const { texto, faltam } = preencher(a.valor, { ...variaveisDe(db, c, cfg, agora), atendente: cfg.loja })
      const veto = faltam.length ? `falta ${faltam.join(', ')}` : vetoDoCanal(CANAIS[c.canal], texto)
      if (veto) anotar(db, id, 'sistema', `Resposta de ${marca} não saiu: ${veto}`, agora)
      else { anotar(db, id, 'robo', texto, agora); responderam.add(regraId) }
    }
  }
  for (const p of passos) {
    if (p.resultado !== 'condicao') db.run('INSERT INTO execucao (regra_id, conversa_id, em, resultado, respondeu) VALUES (?,?,?,?,?)', p.regraId, id, agora, p.resultado, p.resultado === 'rodou' && responderam.has(p.regraId) ? 1 : 0)
  }
  return passos
}

export interface Entrada { clienteId: number; canal: CanalId; texto: string; assunto?: string; externoId?: string; campanhaId?: number; pedidoId?: number }
/** Mensagem que chegou por um canal: continua a conversa do cliente, reabre a recente ou começa outra. */
export function receber(db: Db, m: Entrada, agora: number): { conversaId: number; duplicada: boolean } {
  return db.tx(() => {
    const externo = m.externoId ? `${m.canal}:${m.externoId}` : null
    const repetida = externo && db.get<{ id: number }>('SELECT conversa_id AS id FROM linha WHERE externo_id = ?', externo)
    if (repetida) return { conversaId: repetida.id, duplicada: true }

    const cfg = lerConfig(db)
    const ultima = db.get<Conversa>("SELECT * FROM conversa WHERE cliente_id = ? AND canal = ? ORDER BY status = 'resolvida', mudou_em DESC LIMIT 1", m.clienteId, m.canal)
    const serve = ultima && (ultima.status !== 'resolvida' || agora - ultima.mudou_em <= cfg.reabrirDias * 86_400_000) ? ultima : undefined
    const id = serve?.id ?? db.run(
      'INSERT INTO conversa (cliente_id, canal, assunto, fila_id, pedido_id, campanha_id, criada_em, mudou_em) VALUES (?,?,?,?,?,?,?,?)',
      m.clienteId, m.canal, m.assunto?.trim() || m.texto.slice(0, 60), cfg.filaDoCanal[m.canal], m.pedidoId ?? null, m.campanhaId ?? null, agora, agora).id
    const voltou = serve !== undefined && serve.status !== 'aberta'
    if (serve?.status === 'resolvida') anotar(db, id, 'aberta', 'Reaberta pelo cliente', agora)
    db.run("UPDATE conversa SET status = 'aberta', risco_avisado = 0 WHERE id = ?", id)
    anotar(db, id, 'cliente', m.texto, agora, null, externo)
    db.run('DELETE FROM agenda WHERE conversa_id = ?', id)
    if (m.campanhaId) db.run('UPDATE campanha_envio SET respondeu_em = COALESCE(respondeu_em, ?) WHERE campanha_id = ? AND cliente_id = ?', agora, m.campanhaId, m.clienteId)

    if (pediuParaSair(m.texto)) {
      db.run('UPDATE cliente SET saiu_em = COALESCE(saiu_em, ?) WHERE id = ?', agora, m.clienteId)
      if (m.campanhaId) db.run('UPDATE campanha_envio SET saiu_em = ? WHERE campanha_id = ? AND cliente_id = ?', agora, m.campanhaId, m.clienteId)
      anotar(db, id, 'sistema', 'Saiu das campanhas', agora)
      // Só o pedido de saída não vira trabalho para ninguém; no meio de um atendimento, a conversa segue.
      if (!serve) { gravarStatus(db, id, 'resolvida', agora, null, 'Resolvida: só pediu para sair'); return { conversaId: id, duplicada: false } }
    }
    if (!serve) disparar(db, id, { tipo: 'conversa_criada' }, agora)
    if (voltou) disparar(db, id, { tipo: 'status_mudou', valor: 'aberta' }, agora)
    disparar(db, id, { tipo: 'mensagem_cliente' }, agora)
    distribuir(db, id, agora)
    return { conversaId: id, duplicada: false }
  })
}

export function mudarStatus(db: Db, id: number, status: Status, por: number, agora: number) {
  db.tx(() => {
    const c = acharConversa(db, id)
    if (c.status === status) return
    nomeDaPessoa(db, por)
    const sla = slaDasConversas(db, lerConfig(db), [c], agora).get(id)!
    if (status === 'aguardando' && c.status === 'resolvida') throw new ErroDeRegra('Reabra a conversa antes', 409)
    // Sem isso, pausar seria um jeito de esconder atraso.
    if (status === 'aguardando' && sla.resposta) throw new ErroDeRegra('Responda o cliente antes de aguardar por ele', 409)
    gravarStatus(db, id, status, agora, por)
    disparar(db, id, { tipo: 'status_mudou', valor: status }, agora)
  })
}

export function responder(db: Db, id: number, p: { por: number; texto: string; depois: Status; vistoAte: number }, agora: number) {
  db.tx(() => {
    const c = acharConversa(db, id)
    const autor = nomeDaPessoa(db, p.por)
    const colega = db.get<{ nome: string }>("SELECT p.nome FROM linha l JOIN pessoa p ON p.id = l.pessoa_id WHERE l.conversa_id = ? AND l.tipo = 'equipe' AND l.id > ? AND l.pessoa_id <> ? ORDER BY l.id DESC LIMIT 1", id, p.vistoAte, p.por)
    if (colega) throw new ErroDeRegra(`${primeiroNome(colega.nome)} respondeu enquanto você escrevia`, 409)
    const { texto, faltam } = preencher(p.texto, { ...variaveisDe(db, c, lerConfig(db), agora), atendente: primeiroNome(autor) })
    if (faltam.length) throw new ErroDeRegra(`Falta preencher: ${faltam.join(', ')}`)
    const veto = vetoDoCanal(CANAIS[c.canal], texto)
    if (veto) throw new ErroDeRegra(veto)
    if (c.pessoa_id === null) atribuir(db, id, p.por, agora, `${autor} assumiu`, p.por)
    if (c.status === 'resolvida' && p.depois !== 'resolvida') gravarStatus(db, id, 'aberta', agora, p.por)
    anotar(db, id, 'equipe', texto, agora, p.por)
    if (acharConversa(db, id).status !== p.depois) {
      gravarStatus(db, id, p.depois, agora, p.por)
      disparar(db, id, { tipo: 'status_mudou', valor: p.depois }, agora)
    }
    if (c.simular && acharConversa(db, id).status !== 'resolvida') agendarFala(db, c, texto, agora)
  })
}
function agendarFala(db: Db, c: Conversa, resposta: string, agora: number) {
  const falas = db.all<{ texto: string }>("SELECT texto FROM linha WHERE conversa_id = ? AND tipo = 'cliente' ORDER BY id DESC", c.id)
  const pedido = db.get<{ numero: string }>('SELECT numero FROM pedido WHERE cliente_id = ? ORDER BY id = ? DESC, em DESC LIMIT 1', c.cliente_id, c.pedido_id ?? 0)
  const fala = falaDoCliente({ conversaId: c.id, vez: falas.length, resposta, ultimaFala: falas[0]?.texto ?? '', pedido: pedido?.numero ?? null })
  if (fala) db.run('INSERT INTO agenda (em, conversa_id, texto) VALUES (?,?,?) ON CONFLICT (conversa_id) DO UPDATE SET em = excluded.em, texto = excluded.texto', agora + fala.atraso, c.id, fala.texto)
}

export function transferir(db: Db, id: number, p: { por: number; pessoaId?: number; filaId?: number; motivo: string }, agora: number) {
  db.tx(() => {
    const c = acharConversa(db, id)
    if (c.status === 'resolvida') throw new ErroDeRegra('Reabra a conversa antes', 409)
    const autor = nomeDaPessoa(db, p.por)
    const motivo = p.motivo ? `: ${p.motivo}` : ''
    if (p.pessoaId !== undefined) {
      if (p.pessoaId === c.pessoa_id) throw new ErroDeRegra('A conversa já é dessa pessoa', 409)
      const destino = nomeDaPessoa(db, p.pessoaId)
      if (p.pessoaId !== p.por && !db.get('SELECT 1 FROM pessoa WHERE id = ? AND disponivel = 1', p.pessoaId)) throw new ErroDeRegra(`${destino} está ausente`, 409)
      atribuir(db, id, p.pessoaId, agora, p.pessoaId === p.por ? `${autor} assumiu` : `${autor} transferiu para ${destino}${motivo}`, p.por)
    } else {
      const fila = db.get<{ nome: string }>('SELECT nome FROM fila WHERE id = ?', p.filaId!)
      if (!fila) throw new ErroDeRegra('Fila não encontrada', 404)
      db.run('UPDATE conversa SET fila_id = ?, pessoa_id = NULL WHERE id = ?', p.filaId!, id)
      anotar(db, id, 'sistema', `${autor} transferiu para a fila ${fila.nome}${motivo}`, agora, p.por)
      distribuir(db, id, agora, c.pessoa_id)
    }
  })
}

/** Um passo do relógio: entrega falas agendadas, avisa SLA em risco e tenta distribuir de novo. Pode repetir à vontade. */
export function bater(db: Db, agora: number) {
  return db.tx(() => {
    const falas = db.all<{ id: number; conversa_id: number | null; cliente_id: number | null; campanha_id: number | null; texto: string }>('SELECT * FROM agenda WHERE em <= ? ORDER BY em, id', agora)
    for (const f of falas) {
      db.run('DELETE FROM agenda WHERE id = ?', f.id)
      if (f.conversa_id !== null) {
        const c = acharConversa(db, f.conversa_id)
        receber(db, { clienteId: c.cliente_id, canal: c.canal, texto: f.texto }, agora)
      } else {
        const nome = db.get<{ nome: string }>('SELECT nome FROM campanha WHERE id = ?', f.campanha_id!)!.nome
        receber(db, { clienteId: f.cliente_id!, canal: 'email', texto: f.texto, assunto: `Re: ${nome}`, campanhaId: f.campanha_id! }, agora)
      }
    }
    const abertas = db.all<Conversa>("SELECT * FROM conversa WHERE status = 'aberta'")
    const slas = slaDasConversas(db, lerConfig(db), abertas, agora)
    for (const c of abertas) {
      const s = slas.get(c.id)!
      if (!c.risco_avisado && (s.resposta ?? s.resolucao).situacao !== 'no_prazo') {
        db.run('UPDATE conversa SET risco_avisado = 1 WHERE id = ?', c.id)
        disparar(db, c.id, { tipo: 'sla_em_risco' }, agora)
      }
      if (c.pessoa_id === null) distribuir(db, c.id, agora)
    }
    return { entregues: falas.length }
  })
}

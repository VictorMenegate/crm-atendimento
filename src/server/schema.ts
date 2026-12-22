import type { Db } from './db.ts'
export { semear } from './semente.ts'

/**
 * `linha` é a linha do tempo da conversa: mensagens, notas e mudanças de estado na mesma sequência.
 * O SLA é recalculado dela a cada leitura; não existe relógio gravado que possa divergir.
 */
export function criarTabelas(db: Db) {
  db.exec(`
CREATE TABLE IF NOT EXISTS config (chave TEXT PRIMARY KEY, valor TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS fila (id INTEGER PRIMARY KEY, nome TEXT NOT NULL UNIQUE, automatica INTEGER NOT NULL DEFAULT 0 CHECK (automatica IN (0,1)));
CREATE TABLE IF NOT EXISTS pessoa (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL, disponivel INTEGER NOT NULL DEFAULT 1 CHECK (disponivel IN (0,1)),
  capacidade INTEGER NOT NULL CHECK (capacidade BETWEEN 0 AND 50), ultima_em INTEGER);
CREATE TABLE IF NOT EXISTS fila_pessoa (
  fila_id INTEGER NOT NULL REFERENCES fila(id), pessoa_id INTEGER NOT NULL REFERENCES pessoa(id), PRIMARY KEY (fila_id, pessoa_id));
CREATE TABLE IF NOT EXISTS etiqueta (id INTEGER PRIMARY KEY, nome TEXT NOT NULL UNIQUE COLLATE NOCASE, cor TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS resposta_pronta (id INTEGER PRIMARY KEY, atalho TEXT NOT NULL UNIQUE, titulo TEXT NOT NULL, texto TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS cliente (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL, email TEXT UNIQUE COLLATE NOCASE, telefone TEXT, cidade TEXT NOT NULL DEFAULT '', uf TEXT NOT NULL DEFAULT '',
  criado_em INTEGER NOT NULL, saiu_em INTEGER);
CREATE TABLE IF NOT EXISTS identidade (
  canal TEXT NOT NULL CHECK (canal IN ('chat','email','mercadao')), externo TEXT NOT NULL, cliente_id INTEGER NOT NULL REFERENCES cliente(id), PRIMARY KEY (canal, externo));
CREATE TABLE IF NOT EXISTS pedido (
  id INTEGER PRIMARY KEY, cliente_id INTEGER NOT NULL REFERENCES cliente(id), numero TEXT NOT NULL UNIQUE,
  canal TEXT NOT NULL CHECK (canal IN ('chat','email','mercadao')), item TEXT NOT NULL, categoria TEXT NOT NULL,
  total INTEGER NOT NULL CHECK (total >= 0), status TEXT NOT NULL, em INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS pedido_cliente ON pedido(cliente_id, em);
CREATE TABLE IF NOT EXISTS campanha (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL, texto TEXT NOT NULL, filtro TEXT NOT NULL, criada_em INTEGER NOT NULL, enviada_em INTEGER, exclusoes TEXT NOT NULL DEFAULT '{}');
CREATE TABLE IF NOT EXISTS conversa (
  id INTEGER PRIMARY KEY, cliente_id INTEGER NOT NULL REFERENCES cliente(id), canal TEXT NOT NULL CHECK (canal IN ('chat','email','mercadao')),
  assunto TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta','aguardando','resolvida')),
  prioridade TEXT NOT NULL DEFAULT 'normal' CHECK (prioridade IN ('baixa','normal','alta','urgente')),
  fila_id INTEGER NOT NULL REFERENCES fila(id), pessoa_id INTEGER REFERENCES pessoa(id), pedido_id INTEGER REFERENCES pedido(id), campanha_id INTEGER REFERENCES campanha(id),
  criada_em INTEGER NOT NULL, mudou_em INTEGER NOT NULL, risco_avisado INTEGER NOT NULL DEFAULT 0, simular INTEGER NOT NULL DEFAULT 1 CHECK (simular IN (0,1)));
CREATE INDEX IF NOT EXISTS conversa_status ON conversa(status, pessoa_id);
CREATE INDEX IF NOT EXISTS conversa_cliente ON conversa(cliente_id, canal);
CREATE TABLE IF NOT EXISTS linha (
  id INTEGER PRIMARY KEY AUTOINCREMENT, conversa_id INTEGER NOT NULL REFERENCES conversa(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('cliente','equipe','robo','nota','aberta','aguardando','resolvida','sistema')),
  pessoa_id INTEGER REFERENCES pessoa(id), texto TEXT NOT NULL DEFAULT '', em INTEGER NOT NULL, externo_id TEXT UNIQUE);
CREATE INDEX IF NOT EXISTS linha_conversa ON linha(conversa_id, em, id);
CREATE TABLE IF NOT EXISTS conversa_etiqueta (
  conversa_id INTEGER NOT NULL REFERENCES conversa(id), etiqueta_id INTEGER NOT NULL REFERENCES etiqueta(id) ON DELETE CASCADE, PRIMARY KEY (conversa_id, etiqueta_id));
CREATE TABLE IF NOT EXISTS etapa (id INTEGER PRIMARY KEY, nome TEXT NOT NULL, chance INTEGER NOT NULL CHECK (chance BETWEEN 0 AND 100), parado_dias INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS negocio (
  id INTEGER PRIMARY KEY, cliente_id INTEGER NOT NULL REFERENCES cliente(id), conversa_id INTEGER REFERENCES conversa(id), pessoa_id INTEGER REFERENCES pessoa(id),
  titulo TEXT NOT NULL, valor INTEGER NOT NULL CHECK (valor >= 0), etapa_id INTEGER NOT NULL REFERENCES etapa(id), posicao INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto','ganho','perdido')), motivo TEXT, criado_em INTEGER NOT NULL, movido_em INTEGER NOT NULL, fechado_em INTEGER,
  CHECK (status <> 'perdido' OR motivo IS NOT NULL));
CREATE TABLE IF NOT EXISTS regra (id INTEGER PRIMARY KEY, nome TEXT NOT NULL, ativa INTEGER NOT NULL DEFAULT 1 CHECK (ativa IN (0,1)), definicao TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS execucao (
  id INTEGER PRIMARY KEY, regra_id INTEGER NOT NULL REFERENCES regra(id) ON DELETE CASCADE, conversa_id INTEGER NOT NULL REFERENCES conversa(id),
  em INTEGER NOT NULL, resultado TEXT NOT NULL CHECK (resultado IN ('rodou','sem_efeito','laco')), respondeu INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS execucao_regra ON execucao(regra_id, em);
CREATE INDEX IF NOT EXISTS execucao_conversa ON execucao(conversa_id, regra_id);
CREATE TABLE IF NOT EXISTS campanha_envio (
  campanha_id INTEGER NOT NULL REFERENCES campanha(id), cliente_id INTEGER NOT NULL REFERENCES cliente(id), em INTEGER NOT NULL, respondeu_em INTEGER, saiu_em INTEGER,
  PRIMARY KEY (campanha_id, cliente_id));
CREATE INDEX IF NOT EXISTS envio_cliente ON campanha_envio(cliente_id, em);
CREATE TABLE IF NOT EXISTS agenda (
  id INTEGER PRIMARY KEY, em INTEGER NOT NULL, conversa_id INTEGER UNIQUE REFERENCES conversa(id), cliente_id INTEGER REFERENCES cliente(id), campanha_id INTEGER REFERENCES campanha(id),
  texto TEXT NOT NULL, CHECK ((conversa_id IS NULL) <> (campanha_id IS NULL)));
`)
}

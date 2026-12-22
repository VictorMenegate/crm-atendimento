import type { CanalId } from '../core/canais.ts'
import type { Prioridade } from '../core/sla.ts'
import type { TipoLinha } from './conversas.ts'

/** Tudo aqui é inventado: loja, pessoas, pedidos e conversas. */
export const NOVOS_CONTATOS: { canal: CanalId; assunto: string; texto: string }[] = [
  { canal: 'chat', assunto: 'Qual planta para banheiro?', texto: 'Oi! Meu banheiro tem pouca luz e fica úmido. O que vocês indicam?' },
  { canal: 'mercadao', assunto: 'Pedido não chegou', texto: 'O prazo venceu ontem e a entrega não apareceu. Quero cancelar se não vier até amanhã.' },
  { canal: 'email', assunto: 'Orçamento para recepção', texto: 'Bom dia, preciso de um orçamento de 12 vasos médios com plantas de sombra para uma recepção.' },
  { canal: 'chat', assunto: 'Muda chegou quebrada', texto: 'A costela-de-adão chegou com duas folhas quebradas. Dá para trocar?' },
  { canal: 'email', assunto: 'Nota fiscal', texto: 'Podem reenviar a nota do meu último pedido? Não achei no e-mail.' },
  { canal: 'mercadao', assunto: 'Tamanho do vaso', texto: 'O vaso de cimento de 25 cm tem furo embaixo?' },
]

/** nome, cidade, UF, canal de origem */
export const CLIENTES: [string, string, string, CanalId][] = [
  ['Helena Vidal', 'Campinas', 'SP', 'chat'], ['Otávio Brandão', 'Belo Horizonte', 'MG', 'email'], ['Renata Couto', 'Curitiba', 'PR', 'mercadao'], ['Mauro Seixas', 'São Paulo', 'SP', 'chat'],
  ['Lívia Portela', 'Niterói', 'RJ', 'chat'], ['Tadeu Arantes', 'Londrina', 'PR', 'mercadao'], ['Yara Bittencourt', 'Santos', 'SP', 'email'], ['Célio Drummond', 'Uberlândia', 'MG', 'chat'],
  ['Nádia Furtado', 'Joinville', 'SC', 'email'], ['Ruan Valadares', 'São Paulo', 'SP', 'mercadao'], ['Ivone Saldanha', 'Rio de Janeiro', 'RJ', 'chat'], ['Fábio Quintela', 'Sorocaba', 'SP', 'chat'],
  ['Marta Leitão', 'Porto Alegre', 'RS', 'email'], ['Jonas Peçanha', 'Vitória', 'ES', 'mercadao'], ['Elisa Navarro', 'São Paulo', 'SP', 'chat'], ['Danilo Rangel', 'Goiânia', 'GO', 'email'],
  ['Priscila Bastos', 'Ribeirão Preto', 'SP', 'chat'], ['Válter Moura', 'Juiz de Fora', 'MG', 'mercadao'], ['Sônia Abrantes', 'Florianópolis', 'SC', 'email'], ['Hugo Teles', 'São Paulo', 'SP', 'chat'],
  ['Clarice Amorim', 'Petrópolis', 'RJ', 'chat'], ['Everton Pires', 'Maringá', 'PR', 'mercadao'], ['Joana Siqueira', 'Campinas', 'SP', 'email'], ['Lauro Medina', 'Contagem', 'MG', 'chat'],
  ['Aline Bueno', 'São Paulo', 'SP', 'email'], ['Bento Carvalhal', 'Brasília', 'DF', 'chat'], ['Tereza Galvão', 'Blumenau', 'SC', 'chat'], ['Murilo Chaves', 'Osasco', 'SP', 'mercadao'],
  ['Cíntia Lacerda', 'Rio de Janeiro', 'RJ', 'email'], ['Gérson Dutra', 'Caxias do Sul', 'RS', 'chat'], ['Paula Vilhena', 'São Paulo', 'SP', 'chat'], ['Nestor Falcão', 'Salvador', 'BA', 'email'],
  ['Rebeca Mattos', 'Jundiaí', 'SP', 'chat'], ['Ciro Penteado', 'Recife', 'PE', 'email'], ['Iara Montenegro', 'Curitiba', 'PR', 'chat'], ['Samuel Goulart', 'São Paulo', 'SP', 'mercadao'],
]
/** item, categoria, preço em centavos */
export const PRODUTOS: [string, string, number][] = [
  ['Costela-de-adão média', 'Folhagens', 12990], ['Jiboia pendente', 'Folhagens', 5990], ['Zamioculca', 'Folhagens', 8990], ['Kit 6 suculentas', 'Suculentas', 7490], ['Terrário aberto', 'Suculentas', 14990],
  ['Vaso de cimento 25 cm', 'Vasos', 9990], ['Trio de vasos de barro', 'Vasos', 11990], ['Vaso autoirrigável', 'Vasos', 6490], ['Orquídea phalaenopsis', 'Flores', 10990], ['Lírio-da-paz', 'Flores', 6990],
  ['Substrato 10 L', 'Cuidados', 3490], ['Kit poda e adubo', 'Cuidados', 8490],
]

export interface Roteiro {
  /** Posição em CLIENTES, a partir de 1. */
  cliente: number; canal: CanalId; assunto: string; prioridade: Prioridade; fila: number; pessoa: number | null; etiquetas: number[]
  /** Minutos úteis atrás, tipo, texto, pessoa. */
  falas: [number, TipoLinha, string, number?][]
}
export const ATIVAS: Roteiro[] = [
  { cliente: 1, canal: 'chat', assunto: 'Vaso chegou trincado', prioridade: 'alta', fila: 2, pessoa: 1, etiquetas: [1, 5], falas: [
    [402, 'cliente', 'Oi, meu pedido chegou agora, mas o vaso de cimento veio trincado de um lado.'],
    [402, 'sistema', 'Prioridade alta, por “Troca ou defeito”'],
    [391, 'equipe', 'Oi, Helena! Que pena. Consegue mandar uma foto da trinca e da caixa? Com ela já abro a troca.', 1],
    [391, 'aguardando', 'Aguardando cliente'],
    [131, 'cliente', 'Mandei as duas. A caixa estava amassada bem nesse canto.'],
    [118, 'nota', 'Foto conferida: dano de transporte. A Rota Sul paga a troca se abrirmos até amanhã.', 3],
    [112, 'equipe', 'Recebi, obrigada! Foi no transporte mesmo. Posso enviar outro igual, sem custo. Prefere a troca ou o estorno?', 1],
    [112, 'aguardando', 'Aguardando cliente'],
    [33, 'cliente', 'Prefiro a troca. É presente e a festa é no sábado, dá tempo?'],
    [31, 'cliente', 'Se não der, posso buscar em algum lugar?'] ] },
  { cliente: 2, canal: 'email', assunto: 'Orçamento de 40 vasos para escritório', prioridade: 'alta', fila: 1, pessoa: 1, etiquetas: [3], falas: [
    [610, 'cliente', 'Bom dia. Estamos montando um escritório e preciso de 40 vasos com folhagens para pouca luz. Vocês fazem atacado?'],
    [588, 'equipe', 'Bom dia, Otávio! Fazemos. Para pouca luz sugiro zamioculca e jiboia. Qual é o andar e a data da mudança?', 1],
    [588, 'aguardando', 'Aguardando cliente'],
    [24, 'cliente', 'É no 3º andar, com elevador. A mudança é daqui a três semanas. Podem mandar o valor com entrega?'] ] },
  { cliente: 5, canal: 'chat', assunto: 'Folhas amareladas na zamioculca', prioridade: 'normal', fila: 2, pessoa: 1, etiquetas: [4], falas: [
    [75, 'cliente', 'Comprei uma zamioculca há um mês e as folhas estão amarelando. O que faço?'],
    [62, 'equipe', 'Oi, Lívia! Costuma ser excesso de água. De quanto em quanto tempo você rega?', 1],
    [38, 'cliente', 'Duas vezes por semana, e o vaso não tem prato.'] ] },
  { cliente: 6, canal: 'mercadao', assunto: 'Cadê meu pedido?', prioridade: 'alta', fila: 3, pessoa: 1, etiquetas: [6, 2], falas: [
    [140, 'cliente', 'O rastreio não muda faz três dias. Se não chegar amanhã vou cancelar.'],
    [140, 'sistema', 'Prioridade alta, por “Cancelamento pede retenção”'],
    [140, 'nota', 'Antes de cancelar, ofereça reenvio ou crédito.'],
    [121, 'equipe', 'Oi, Tadeu! Falei com a Rota Sul: o pacote está no centro de Londrina e sai para entrega amanhã cedo.', 1],
    [8, 'cliente', 'Certo. Precisa ter alguém para assinar?'] ] },
  { cliente: 8, canal: 'chat', assunto: 'Retirada na loja', prioridade: 'baixa', fila: 1, pessoa: 1, etiquetas: [], falas: [
    [96, 'cliente', 'Dá para comprar pelo site e retirar aí?'],
    [80, 'equipe', 'Dá sim, Célio! Escolha “Retirar” no fim da compra. Fica pronto em duas horas de expediente.', 1],
    [22, 'cliente', 'Boa. E vocês embrulham para presente?'] ] },
  { cliente: 11, canal: 'chat', assunto: 'Lista de casamento', prioridade: 'normal', fila: 1, pessoa: 1, etiquetas: [3], falas: [
    [300, 'cliente', 'Queria 80 suculentas pequenas como lembrança de casamento. Fazem?'],
    [282, 'equipe', 'Fazemos, Ivone! Com 80 unidades cada uma sai por R$ 8,90, já com o vasinho de barro.', 1],
    [240, 'cliente', 'Amei! Vou confirmar a quantidade com a família.'],
    [236, 'equipe', 'Combinado. Deixo o valor reservado até sexta.', 1] ] },
  { cliente: 3, canal: 'mercadao', assunto: 'Veio a planta errada', prioridade: 'alta', fila: 2, pessoa: null, etiquetas: [1], falas: [
    [21, 'cliente', 'Pedi lírio-da-paz e veio jiboia. Quero trocar.'], [21, 'sistema', 'Prioridade alta, por “Troca ou defeito”'] ] },
  { cliente: 9, canal: 'email', assunto: 'Endereço de entrega errado', prioridade: 'urgente', fila: 3, pessoa: null, etiquetas: [2, 5], falas: [
    [19, 'cliente', 'Coloquei o número errado no endereço e o pedido já saiu. Conseguem avisar a transportadora?'] ] },
  { cliente: 10, canal: 'mercadao', assunto: 'O vaso autoirrigável vaza?', prioridade: 'normal', fila: 1, pessoa: null, etiquetas: [], falas: [[12, 'cliente', 'O vaso autoirrigável pode ficar em cima de móvel de madeira?']] },
  { cliente: 4, canal: 'chat', assunto: 'Cupom não aplica', prioridade: 'normal', fila: 1, pessoa: 2, etiquetas: [], falas: [
    [70, 'cliente', 'O cupom de primeira compra não está entrando no carrinho.'] ] },
  { cliente: 12, canal: 'chat', assunto: 'Adubo para orquídea', prioridade: 'baixa', fila: 2, pessoa: 3, etiquetas: [4], falas: [
    [130, 'cliente', 'Qual adubo uso na orquídea fora da floração?'], [104, 'equipe', 'Oi, Fábio! Um equilibrado, metade da dose, a cada quinze dias.', 3], [55, 'cliente', 'E no inverno, continuo?'] ] },
  { cliente: 13, canal: 'email', assunto: 'Nota fiscal com CNPJ', prioridade: 'normal', fila: 2, pessoa: 3, etiquetas: [], falas: [
    [230, 'cliente', 'Preciso da nota no CNPJ 11.222.333/0001-81. Ainda dá para trocar?'], [214, 'equipe', 'Dá sim, Marta. Estou emitindo a nova e envio hoje.', 3] ] },
  { cliente: 14, canal: 'mercadao', assunto: 'Prazo para o Espírito Santo', prioridade: 'normal', fila: 1, pessoa: 2, etiquetas: [], falas: [
    [190, 'cliente', 'Entregam muda viva em Vitória?'], [160, 'equipe', 'Entregamos, Jonas! De 4 a 6 dias, com embalagem ventilada. Qual planta você quer?', 2], [160, 'aguardando', 'Aguardando cliente'] ] },
  { cliente: 15, canal: 'chat', assunto: 'Troca de vaso por um maior', prioridade: 'normal', fila: 2, pessoa: 1, etiquetas: [1], falas: [
    [420, 'cliente', 'Comprei o vaso de 25 cm, mas queria o maior. Posso trocar?'], [405, 'equipe', 'Pode, Elisa! Ele está sem uso? Se sim, gero a etiqueta de devolução.', 1], [405, 'aguardando', 'Aguardando cliente'] ] },
  { cliente: 7, canal: 'email', assunto: 'Parceria com ateliê', prioridade: 'baixa', fila: 1, pessoa: 4, etiquetas: [3], falas: [
    [900, 'cliente', 'Tenho um ateliê de cerâmica e gostaria de propor vasos assinados.'], [840, 'equipe', 'Que ideia boa, Yara! Pode mandar o catálogo e a sua tabela?', 4], [840, 'aguardando', 'Aguardando cliente'] ] },
]

/** assunto, pergunta, resposta, volta do cliente, desfecho, etiqueta */
export const HISTORICO: [string, string, string, string, string, number | null][] = [
  ['Prazo de entrega', 'Quanto tempo leva para chegar?', 'De 3 a 5 dias úteis depois do pagamento.', 'E se eu não estiver em casa?', 'A transportadora tenta de novo no dia seguinte.', 2],
  ['Rega no verão', 'Preciso regar mais no calor?', 'Sim, mas confira a terra com o dedo antes.', 'Está seca só em cima.', 'Então espere mais um dia.', 4],
  ['Pagamento em análise', 'Meu pagamento está em análise desde ontem.', 'Já aparece aprovado aqui. O pedido segue hoje.', 'Que bom, obrigado!', 'Qualquer coisa, é só chamar.', null],
  ['Segunda via da nota', 'Onde encontro a nota?', 'Acabei de reenviar para o seu e-mail.', 'Chegou, obrigada!', 'Ótimo. Bom dia!', null],
  ['Folha quebrada no transporte', 'Uma folha chegou quebrada.', 'Pode cortar na base que ela rebrota. Quer um desconto na próxima?', 'Quero sim!', 'Deixei um crédito no seu cadastro.', 1],
  ['Vaso para jiboia', 'Qual vaso serve para uma jiboia grande?', 'O de 25 cm com furo dá conta por dois anos.', 'Vem com prato?', 'O prato vai junto.', null],
  ['Compra para empresa', 'Vocês atendem empresas?', 'Atendemos, com nota e desconto por volume.', 'Vou levar a proposta para a diretoria.', 'Combinado, fico à disposição.', 3],
  ['Rastreio parado', 'O rastreio não atualiza.', 'O pacote está em trânsito e chega amanhã.', 'Chegou hoje cedo!', 'Que bom. Aproveite!', 2],
]

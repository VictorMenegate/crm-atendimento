# CRM de Atendimento

Caixa única para conversas de chat, e-mail e marketplace, com prazos contados em horas de expediente, funil de vendas e automações.

![Caixa em três colunas: conversas por urgência, a conversa com a fita do prazo e os dados do cliente](docs/inicio.png)

A loja, as pessoas, os pedidos e os canais são fictícios. Nenhuma mensagem sai do computador: os canais são simulados.

## O que faz

- **Caixa** ordenada por urgência. O pavio embaixo de cada conversa encurta com o prazo; a fita no topo da conversa mostra o tempo corrido, as pausas e o que resta.
- **Atendimento**: respostas prontas com variáveis (digite `/`), notas internas, etiquetas, prioridade, transferência com motivo e aviso quando um colega respondeu antes.
- **Filas** com distribuição automática por ocupação, ou manual, puxando a conversa mais urgente.
- **Cliente simulado**, que responde sozinho depois de alguns segundos. Também dá para falar por ele ou simular um contato novo.
- **Funil** em quadro, com arrastar e soltar, previsão pela chance de cada etapa e aviso de negócio parado.
- **Ficha do cliente**, com conversas, pedidos, negócios e campanhas na mesma linha do tempo.
- **Automações** de gatilho, condição e ação, com ensaio em uma conversa real sem gravar nada.
- **Campanhas** por segmento, mostrando quem fica de fora e por quê.
- **Desempenho**: mediana e p90 do tempo de resposta por pessoa e canal.

![Automações, com o aviso de duas regras que se acionam em círculo](docs/automacoes.png)

![Mediana e p90 do tempo de resposta por pessoa](docs/desempenho.png)

## Como rodar

Precisa de Node 22.18 ou mais novo e pnpm.

```sh
pnpm install
pnpm build
pnpm start      # http://localhost:3000
```

Para desenvolver, `pnpm dev` abre a interface em http://localhost:5173 com a API na porta 3000. O banco é um arquivo SQLite (`app.db`), criado com dados de exemplo na primeira vez. Os prazos do exemplo partem dessa hora: para recomeçar, apague o arquivo.

### Demo no navegador

`pnpm build:demo` gera `dist-demo/`, uma página estática em que a mesma API roda dentro do navegador, sobre SQLite em WebAssembly. Recarregar a página volta aos dados de exemplo.

## Decisões técnicas

**O prazo é calculado, não gravado.** Mensagens, notas e mudanças de estado ficam numa única linha do tempo, e `src/core/sla.ts` refaz os dois relógios (resposta e resolução) a partir dela. Não há contador que possa divergir da conversa. Em troca, mudar o expediente, a meta ou a prioridade reavalia também o passado, e a conta cresce com o histórico: numa base grande, seria preciso guardar o resultado das conversas encerradas.

**Pausar não esconde atraso.** Aguardar o cliente para os relógios, mas só é possível depois de respondê-lo. Resposta de robô não conta como resposta. O tempo de cada resposta fica com quem a escreveu, mesmo que a conversa mude de dono.

**O laço de automação termina por construção.** Uma ação que não muda nada não gera evento, e cada regra roda no máximo uma vez por cascata. Assim, o número de rodadas nunca passa do número de regras. A mesma regra também espera quatro horas para responder de novo à mesma conversa, o que segura dois robôs falando entre si. A tela aponta os ciclos possíveis, mas ignora as condições, então pode avisar de um ciclo que na prática não fecha.

**O público da campanha é refeito no envio.** Quem pediu para sair depois da prévia não recebe, e se o público cresceu o envio para e pede nova conferência. O pedido de saída só vale quando é a mensagem inteira: “quero parar de regar” não descadastra ninguém.

**Percentil sem interpolação.** Mediana e p90 usam o posto mais próximo e devolvem sempre um tempo que aconteceu. Com poucas respostas o p90 é quase o pior caso, por isso a quantidade aparece ao lado.

O que ele não resolve: não há login (a pessoa é escolhida na barra lateral), anexos, conexão com canais reais nem horário de verão, porque o fuso é um deslocamento fixo. A tela consulta o servidor a cada quatro segundos, em vez de receber avisos. O cliente simulado reconhece palavras-chave; não entende a conversa.

## Estrutura

```
src/core/     regras puras: expediente, SLA, automação, distribuição, segmento, funil
src/server/   esquema, dados de exemplo, conversas e rotas (Hono + SQLite)
src/web/      telas em React
src/demo/     adaptador de banco para o navegador
tests/        regras e API
```

`POST /api/entrada` é a porta de entrada dos canais; repetir o mesmo `externoId` não duplica a mensagem.

## Testes

`pnpm check` roda tipos, testes e build. `CHROMIUM=/caminho/do/chromium pnpm captura` refaz as imagens de `docs/` e falha se houver erro no console ou rolagem lateral.

## Licença

MIT

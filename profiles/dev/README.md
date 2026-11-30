# Jira QuickFill DEV — Meu progresso

Painel para o dia a dia de quem desenvolve. Mostra **como está o seu dia**, **como você vem
indo nos últimos dias** e **onde estão as suas demandas**, sempre de olho na equipe.
As abas do painel são só de leitura. No quadro do Jira, o **DashFill** aponta as horas pelo cronômetro do
Meu dia e, no Deploy, cria o card "Realizando Deploy" e move as demandas (sempre pedindo confirmação).
Para criar subtarefas, use o Jira ou o **QuickFill QA**.

A barra **Espaço · Todos | MEED | SUS** vale para todas as abas.

## DashFill no quadro

Ligue pelo botão **DashFill** no canto do quadro. Ao passar o mouse num card aparecem, na lateral direita
dele, **+** (abre a demanda na barra de baixo) e **⇪** (coloca ou tira da lista do deploy). Os botões ficam
por cima do próprio card, sem mudar a altura dele; um card na lista do deploy deixa o ⇪ sempre à vista.

**Cronômetro no Meu dia**

Ao ligar o DashFill, o **Meu dia** abre sobre os links da barra lateral esquerda do Jira. Ao arrastar a borda da lateral, o cartão acompanha a largura dela. Clique em **−** para minimizá-lo.
Ao minimizar, o cartão vira uma faixa **Meu dia** no rodapé da própria lateral esquerda. Se houver um cronômetro ativo, a faixa mostra o tempo em andamento. Clique nela para voltar à mesma tela.

O **+** acima da linha do tempo abre o editor ao lado do cartão. Use as setas ou o calendário para escolher o dia. Em **Minhas demandas**, escolha a tarefa e preencha **Início** e **Fim** ou marque os dois pontos na linha. Para registrar uma pausa, adicione outro intervalo quando retomar o trabalho. Os intervalos a confirmar ficam no rodapé. Os rascunhos de cada data ficam disponíveis enquanto a aba do Jira estiver aberta.

Clique em um trecho azul para selecionar a demanda daquele apontamento. Ela aparece em **Minhas demandas**, mesmo que hoje esteja atribuída a outra pessoa. **Abrir no Jira** abre a demanda em outra aba. Para corrigir o registro, altere os horários, clique em **Aplicar ao rascunho** e confira o horário anterior e o proposto. **Confirmar apontamento** grava as alterações do dia selecionado.

Antes de confirmar, arraste o pino superior para ajustar o início ou o inferior para ajustar o fim. O horário, a duração e o total acompanham o arraste. Pelo teclado, selecione o pino com Tab e ajuste com as setas. Em **Apontamentos do dia**, clique em **Excluir** ao lado do registro e confirme em **Excluir do Jira**. Na visão completa, o **×** no cabeçalho do Meu dia devolve o cartão à lateral esquerda.

- **Começa sozinho** quando uma demanda sua entra em *Em andamento* (até 15 min depois), contando da hora
  em que ela entrou. PR, Deploy, Validação e Impedido não contam como andamento.
- **▶** numa demanda em andamento começa o cronômetro nela. Se outra estava rodando, ela é pausada e
  o tempo dela é apontado antes.
- **⏸ Pausar e apontar** registra no Jira o tempo até agora (abaixo de 1 minuto não aponta nada).
  **Desfazer** apaga esse apontamento nos 30 segundos seguintes.
- Se a demanda que está rodando **sai de Em andamento** (foi para PR, por exemplo), o cronômetro para
  e aponta até a hora da mudança.
- **✕** descarta sem apontar. O que você pausou ou descartou não volta a começar sozinho no mesmo dia.
- O cronômetro é um só para todas as abas do Jira e continua rodando se você fechar a página.
- No quadro, o card da demanda que está rodando ganha uma faixa embaixo com o **tempo correndo**, a
  **data limite** (em vermelho se venceu) e o **tempo apontado contra a estimativa original**, contando o de
  agora (quanto resta ou quanto passou). Se o cronômetro está numa subtarefa, a faixa aparece no card da
  demanda-mãe, com a chave da subtarefa.

A barra de baixo tem **Demanda**, **Foco** (todas as suas demandas abertas, com ▶ para começar) e **Deploy**.

**Com o modal da demanda aberto** (clicando num card do quadro), o espaço vazio à esquerda do modal vira o
**Meu dia da demanda**: a meta do dia, o cronômetro e a demanda com as subtarefas dela (ou as outras
subtarefas, se você abriu uma subtarefa), cada uma com ▶ / ⏸ e quanto você apontou hoje. **⇥** expande o
painel com o total de cada uma e as ações (deploy, copiar, abrir em nova aba); **⇤** recolhe. Clicar no
painel não fecha o modal. Se não sobrar espaço ao lado do modal, fica só uma aba fina com o relógio, que
abre o painel.

## Voltar de onde parou (3.11)

Fechar clicando fora, com **Esc**, abrindo uma demanda no Jira ou trocando de aba do navegador guarda a tela:
aba, rolagem, filtros, buscas, cartões abertos e o dia escolhido. Ao reabrir, volta igual, com os
dados que já estavam carregados (até 10 min; o ↻ sempre busca de novo). O **X** fecha de verdade: limpa isso e,
na próxima vez, tudo vem do Jira.

## Novidades da 3.5

- **Progresso › Sprint:** opção **Todas as sprints atuais (MEED + SUS)**; na sprint, tudo (metas, média, sequência,
  gráficos) conta só as horas em demandas da(s) sprint(s). Barras por espaço e, em "Onde foi seu tempo", a sua
  atuação em cada demanda dia a dia.
- **Demandas:** primeiro **Em seu nome agora** (com **▶ atuando agora**), depois Feito, Reaberto, Deploy,
  Validação e **Finalizados** — essas colunas mostram só o que entrou nelas no período (Hoje = hoje).
  O card de deploy vira **Deploy DES** (MEED) ou **Deploy HMP** (SUS). **Impedido** tem card próprio.
- **Personalizar:** blocos separados por tela, intervalo de atualização e "Restaurar padrão".

## Hoje

- **Anel do dia:** horas apontadas até o teto. O ponto amarelo marca a meta. Ao lado, uma frase
  direta: *Faltam 1h20 (dá tempo, restam 2h de jornada)*, *Meta batida! 🎉* ou *Passou do teto*.
- **Chips:** 🔥 dias seguidos batendo a meta, a sua média dos últimos 10 dias e quantas demandas
  você tocou no dia.
- **Ritmo:** *Até 15:10 você costuma ter 3h; hoje está com 2h (−1h)*.
- **Linha do tempo** com a marca de *agora* e a lista **No que você atuou**, com a fatia de cada
  demanda no dia e o botão ↗ para abrir no Jira.
- **Seus últimos dias:** barras dos últimos 10 dias úteis contra a meta. Clique em uma barra para
  abrir aquele dia. Também dá para navegar com ‹ › e pelo calendário.
- **Equipe no dia:** média de quem apontou, onde você está em relação a ela, quem bateu a meta,
  a barra de cada pessoa contra a própria meta e **🤝 quem atuou nas mesmas demandas que você**.
- Atualiza sozinho a cada minuto enquanto estiver aberto em *hoje*.

**⋯ Personalizar:** ajusta a **meta diária** com − / + (ela é salva nas Opções) e liga ou desliga
cada bloco: ritmo, sequência, linha do tempo, demandas, equipe, comparação semanal, "onde foi seu
tempo" e a atualização automática.

## Progresso

Período: **Semana · 14 dias · 30 dias · Sprint**.

- Horas apontadas (▲/▼ contra o período anterior de mesmo tamanho), média por dia útil, dias com
  meta e a 🔥 sequência atual com a melhor do período.
- **Dia a dia:** barras com a linha da meta, em verde quando bateu, azul quando ficou abaixo e
  vermelho quando passou do teto. Clique em um dia para abrir o *Hoje* daquele dia.
- **Esta semana x semana passada**, comparando até o mesmo dia da semana.
- **Onde foi seu tempo:** as demandas que mais consumiram horas, com a % de cada uma, e a divisão MEED x SUS.

**Sprint:** as datas vêm do quadro de cada espaço, a cada abertura. Quadros *scrum* e de projetos
gerenciados pela equipe são aceitos. Se nenhum quadro do espaço tiver sprints, as sprints saem do
campo *Sprint* das próprias demandas do espaço. Quando uma sprint fecha e
outra começa, o período acompanha sozinho. No seletor aparecem a sprint atual e as 3 últimas
encerradas de cada espaço (MEED e SUS, cada uma com suas datas). O cartão da sprint mostra o dia
(*dia 8 de 11 úteis*), quanto falta, o objetivo e as concluídas da sprint, e o gráfico vai até o
último dia dela. Com **só demandas da sprint** ligado, as horas contam apenas as demandas do
backlog da sprint e as subtarefas delas. Meta, média e sequência continuam usando o dia inteiro.

## Demandas

Os cartões seguem as colunas do quadro: **Em andamento · Reaberto · Feito · Deploy HMP/DES ·
Validação · Entregues**.

O filtro (**Hoje · 7 · 14 · 30 dias**) mostra só as demandas que **se movimentaram no período**:
entraram na coluna atual, receberam horas suas ou foram movidas por você. No **Hoje** aparece apenas
o que aconteceu hoje. O que está em seu nome mas parado fica em um bloco recolhido, *Em seu nome,
sem movimento*, para não poluir os cartões.

- **Prioridade do Jira** em cada demanda, com cor por criticidade. A linha *Prioridade* mostra
  quantas há de cada uma, e clicar filtra. As mais críticas aparecem primeiro.
- **Reaberto:** o que voltou de Feito, Deploy, Validação ou Concluído para desenvolvimento no
  período, com quem devolveu e quando.
- O deploy de produção (PRD) fica fora dos cartões. Aparece só como contagem no rodapé.

## Velocidade

- Os apontamentos já vêm junto da busca do Jira, e só se faz uma chamada extra por demanda
  quando ela tem mais de 20 apontamentos.
- O histórico fica guardado no navegador: ao abrir, aparece na hora e só os últimos dias são relidos.
- Trocar o dia no *Hoje* é instantâneo dentro do que já foi carregado. Fora disso, busca só os dias que faltam.
- A *Equipe no dia* usa uma leitura leve, só do dia, e as Demandas leem apenas as suas, com cache.

## Equipe

Ao vivo a cada 30 s, com meta e teto por pessoa. Com **Todos**, soma MEED e SUS,
independentemente do campo *Projetos* da Equipe nas Opções.

- **Resumo:** horas da equipe no dia, média, e uma barra com quantos bateram a meta, ficaram
  abaixo, passaram do teto ou não apontaram. Clicar filtra.
- **Cartões:** cada pessoa com um anel de progresso no avatar, as horas contra a meta, o que fez
  por último ("agora há pouco 14:30 · SUS-2097") e as barrinhas dos últimos dias. Clique para ver
  os detalhes (linha do tempo, demandas, meta/teto).
- **Linha do tempo:** todos na mesma régua de horário, com a marca de *agora*, para ver quem estava
  em quê ao mesmo tempo.
- **Últimos apontamentos:** os lançamentos mais recentes da equipe, ao vivo.

## Instalação

1. Descompacte `jira-quickfill-dev.zip` e carregue a pasta `jira-quickfill-dev` em
   `chrome://extensions` (Modo do desenvolvedor › Carregar sem compactação).
2. Nas Opções, preencha a conexão ou importe a configuração exportada do QuickFill QA.
3. No Jira, abra pelo botão **DEV** (acima do ⏱) ou com **Ctrl+Shift+Y**.

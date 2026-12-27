# site-minecraft

Behemoth Engine é uma demonstração de um mundo de blocos em 3D. O jogo roda
no navegador e precisa de WebGL para entrar no mundo. O motor e a biblioteca
Three.js são servidos localmente e carregados apenas quando você inicia o jogo.

```sh
npm ci
npm start
```

Abra [a página inicial](http://127.0.0.1:8080/) ou
[o menu do jogo](http://127.0.0.1:8080/behemoth_voxel_engine%20%281%29.html).
Inicie um mundo e clique na área do jogo para capturar o mouse. Use WASD para
se mover, os botões do mouse para interagir, E para o inventário e P ou Esc
para pausar. Há controles na tela para dispositivos com toque.
O [guia de campo](http://127.0.0.1:8080/guia.html) também funciona sem o motor.
Mundo solo salvo, configurações e conquistas são armazenados neste navegador.
O modo solo também funciona em um host estático, sem servidor WebSocket.

## Jogar com amigos

1. A pessoa que hospeda roda os comandos acima com Node.js 24 e mantém o
   terminal aberto. O servidor HTTP e WebSocket usam a mesma porta (8080
   por padrão). Defina `PORT` para outra porta ou `HOST=127.0.0.1` para
   restringir o acesso ao próprio computador.
2. No menu, escolha **Jogar com amigos**, informe um apelido e clique em
   **Criar sala**. Compartilhe o código mostrado no jogo.
3. Na mesma rede, os amigos abrem `http://IP-DO-HOST:8080/` (use o IP local
   da máquina que hospeda), seguem para o menu, informam apelido e código e
   escolhem **Entrar na sala**. Se necessário, permita essa porta no
   firewall **só para a rede privada**. `localhost` funciona apenas para quem hospeda.
4. Abra **Chat da sala** no menu de pausa (P ou o botão de pausa no toque).
   **Voltar ao menu principal** encerra a participação.

Para jogar fora da rede local, um túnel HTTPS com suporte a WebSocket pode
apontar para `http://127.0.0.1:8080`. Em Render ou Fly, configure um serviço
Node com `npm ci` e `npm start`, ouvindo em `0.0.0.0` na porta esperada pela
plataforma; mantenha apenas uma instância. Use o mesmo endereço público HTTPS
para abrir o jogo e para o WebSocket (o navegador escolhe WSS
automaticamente). Se houver um proxy, preserve o cabeçalho Host público.
Nenhum serviço externo é necessário para jogar na rede local. Se a página
abrir pelo proxy, mas o jogo não entrar na sala, confira se o proxy encaminha
a conexão WebSocket em `/room` para a mesma instância que serve a página.

O servidor é para grupos de confiança, não um servidor oficial de Minecraft.
O código da sala funciona como convite; não há contas nem moderação. Cada
sala aceita até oito jogadores e guarda os blocos alterados em memória.
Uma queda breve tenta reconectar automaticamente na mesma aba; a vaga fica
reservada por 60 segundos. Sair explicitamente, recarregar a página ou
encerrar o servidor não preserva a sessão. Quando a última vaga é liberada,
a sala e suas alterações são descartadas. Inventário, criaturas, clima e
progresso do tutorial são locais; posições, avatares, chat e edição de blocos
são compartilhados. Criaturas não alteram o terreno no modo online.

## Arquitetura

- O navegador executa o motor voxel, renderização WebGL e jogo solo.
- `multiplayer-server.js` serve os arquivos estáticos e replica eventos de
  sala sobre WebSocket. O servidor valida edições contra o terreno-base e o
  estado da sala antes de propagá-las.
- `assets/room-protocol.js` define as mensagens aceitas. As salas são mantidas
  em memória: não escale horizontalmente sem implementar estado compartilhado.

No modo solo, o mundo salvo é local ao perfil e à origem (protocolo,
domínio e porta). Trocar de origem não carrega o mundo anterior; o código
de sala também não transfere o progresso solo.

## Testes

Execute `npm ci`, `npx playwright install chromium` e `npm run check`. O
Playwright inicia o próprio servidor e usa dois contextos independentes para
verificar a sala. Não é preciso abrir portas externas para testar.

Para isolar uma falha, use `npm test` para protocolo, servidor e perfil local;
use `npm run test:e2e` para testar o jogo e as salas no Chromium.
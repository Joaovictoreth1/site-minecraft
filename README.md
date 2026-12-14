# site-minecraft

Behemoth Engine é uma demonstração de um mundo de blocos em 3D. O jogo roda
no navegador e precisa de WebGL para entrar no mundo. O motor e a biblioteca
Three.js são servidos localmente e carregados apenas quando você inicia o jogo.

```sh
python3 -m http.server 8080 --bind 127.0.0.1
```

Abra [a página inicial](http://127.0.0.1:8080/) ou
[o menu do jogo](http://127.0.0.1:8080/behemoth_voxel_engine%20%281%29.html).
Inicie um mundo e clique na área do jogo para capturar o mouse. Use WASD para
se mover, os botões do mouse para interagir, E para o inventário e P ou Esc
para pausar. Há controles na tela para dispositivos com toque.
O [guia de campo](http://127.0.0.1:8080/guia.html) também funciona sem o motor.
Mundo salvo, configurações e conquistas são armazenados neste navegador.

Execute `npm ci`, `npx playwright install chromium` e `npm run check` para rodar os testes.
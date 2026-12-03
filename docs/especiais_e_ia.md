# Especiais originais e adversários — estado da implementação

## Especiais: revisão por campo, não certificação de fidelidade completa

Todos os 18 especiais agora possuem estrutura nativa parcial baseada nos binários MIPS (`SLUS_008.68` / `SHARED/*.DLL`), sem nenhum placeholder em `reconstruction_pending`: nove com estrutura de lançamento parcial (`launch_structure_partial`) e nove com controladores dedicados em `nativeSpecialControllers.js` (`controller_structure_partial`: Mega Collider, Chain Lightning, Rift Blade, Collector, Compactor, Hard Time, Star Power, Hades Gate e Tribal Magic). Nenhum destes estados certifica fidelidade completa: dano, escalas, velocidades, conversão do relógio nativo e estados completos ainda exigem comparação com o PS1.

A evidência com SHA-256, offsets e instruções está em `native_special_behaviors.json`. Reproduzir: `python tools/audit_special_behaviors.py`. O comando falha se uma afirmação não corresponder à instrução esperada do arquivo original. O inventário anterior de áudio permanece separado em `native_specials_audit.json`.

| Índice | Especial | Estado atual |
|---:|---|---|
| 0 | Tantrum Gun | Um projétil por ativação; modelo nativo de cada variante. |
| 1 | Wheel O' Fortune | Uma roda/projétil; variante rara 1/4 e impulso relativo preservado. |
| 2 | Blazin' Glory | Três cópias da moto, sem impulso fictício no próprio jogador. |
| 3 | Tow Twister | Exige alvo; removido canhão genérico de fallback e gasto de munição sem alvo. |
| 4 | Rolling Thunder | Dois objetos simultâneos, com expansão linear e desaceleração. |
| 5 | Super Invasion | Quatro UFOs com o modelo nativo; removida abdução instantânea da reconstrução anterior. |
| 6 | Mega Collider | Controlador nativo parcial (15 segmentos progressivos a cada 2 ticks, hold de 60 ticks, encolhimento transversal de 30 ticks, amortecimento do disparador 25%/tick, 1 hit por segmento); modelos nativos das partes 1/2/3. |
| 7 | Lemming Missile | Um míssil, em lugar do leque de cinco; apresentação e controlador nativo ainda incompletos. |
| 8 | Smog Check | Um lançamento traseiro com velocidade herdada e amortecimento; removido anel de fogo/dano radial instantâneo. |
| 9 | Chain Lightning | Controlador nativo parcial (cadeia contínua de 180 ticks com salto guloso entre rivais sem escudo, ruptura se esticar além do limite, arco solto caótico e limpeza em morte/clear); modelos nativos das partes 1/2/3. |
| 10 | Rift Blade | Transformação do próprio carro, avanço dirigido ao alvo e retorno; substitui três ondas radiais. Modelo nativo da parte 2. Trajetória vertical e trilhas ainda incompletas. |
| 11 | Disco Inferno | Uma esfera ascendente que emite filhos ao longo do tempo, com modelos de partes 4 e 3/1/2. |
| 12 | Collector | Captura frontal de um veículo, aproximação ao ponto de apoio e ejeção; substitui a cúpula gravitacional. Rig animado e retirada probabilística de arma ainda pendentes. |
| 13 | Compactor | Captura frontal, compressão visual, dois estágios de dano e ejeção; substitui seis morteiros. Animação simplificada, sem reproduzir todos os 56 estados do rig nativo. |
| 14 | Hard Time | Objeto nativo cresce antes de voar; detonação suspende veículos e projéteis próximos por tempo conforme distância. Retoma velocidades e vida dos projéteis; remove dano radial e impulso próprio fictícios. |
| 15 | Star Power | Controlador nativo parcial (satélite que persegue alvo, retículo de mira até 95 ticks, carga de 12 ticks, feixe orbital contínuo e retorno); modelos nativos das partes 1/2/3/4/5. |
| 16 | Hades Gate | Controlador nativo parcial (exige solo + limites da arena, 19 anéis ascendentes a cada 7 ticks, mergulho subterrâneo + ocultação, teletransporte sob o alvo, portal de fogo por 300 ticks com 12 chamas + arremesso vertical, emersão + onda sísmica e restauração garantida de visibilidade/controle); modelos nativos das partes 1/2/3. |
| 17 | Tribal Magic | Controlador nativo parcial (águia espiritual que caça até 450 ticks, mergulha deixando rastros e invoca tornado perseguidor de 330 ticks com desaceleração linear, arremesso vertical + spin contínuo e encolhimento final de 30 ticks); modelos nativos das partes 1/2/3/4/5/7. |

Modelos nativos foram exportados para Tantrum Gun, Rolling Thunder, Super Invasion e Disco Inferno nas variantes stock/Hotrod e qualidades PS1/HD. Blazin’ Glory reutiliza os GLBs da moto. Smog Check ainda usa apresentação provisória de nuvem; Lemming Missile ainda usa modelo genérico e lógica de homing calibrada. Mega Collider ainda não replica explicitamente seus 15 segmentos nativos. As alterações nos especiais não estabelecem que durações/danos do remaster sejam valores decodificados do PS1.

## Adversários: integração com a física moderna

- Antecipação de curvas e frenagem conforme aderência, carga na dianteira e distância de parada.
- Provas de obstáculos em intervalos ao longo da trajetória, com alcance maior em velocidade alta; paredes e rampas íngremes fazem o rival reduzir velocidade antes do contato.
- Recuperação de derrapagem com redução de potência, contraesterço e intervalo que evita confundir uma recuperação intencional com veículo preso.
- Rotas ponderadas por distância e inclinação, substituindo a busca pelo menor número de cruzamentos. Arestas obstruídas podem ser evitadas temporariamente.
- Distância de combate, propensão a abalroar e tempo de afastamento derivados dos atributos do veículo e tipo de especial. As decisões são calibração moderna, não código de IA PS1 portado.
- FFA escolhe quatro rivais entre os 17 disponíveis, sem duplicar o jogador, procurando diversidade entre veículos pesados e ágeis. Os caminhos existentes de seleção de Quest foram preservados.
- Tow Twister só gasta munição com alvo válido ao alcance; Smog Check pode ser usado contra perseguidor atrás do ônibus.

## Validação

130 testes JavaScript e 17 Python aprovados; build de produção aprovada; 742 referências de recursos verificadas no disco e por HTTP. Testes novos cobrem busca ponderada, exclusão de rampas impraticáveis, frenagem antecipada, distância de obstáculos, recuperação de derrapagem, marcha à ré, perfis táticos, diversidade do elenco, contagem dos lançamentos, direção do Smog, existência dos modelos e esfera Disco com emissão no tick 240 antes de remoção.

O teste real no navegador ativou os 18 especiais ao longo de 40 s com os novos rivais: zero erros capturados, média de 30,4 FPS na Intel HD Graphics 630, alvo 1280×720, resolução adaptativa final 1203×676, p95 56,1 ms e maior quadro de 412,8 ms. É um teste de carga com ativação artificial de todos os especiais, não uma comparação controlada com os FPS anteriores nem prova de reprodução correta do jogo original. Relatório e captura locais: `assets_extracted/diagnostics/browser_benchmark_specials_ai.json` e `.jpg`.

Para reproduzir a carga, iniciar o coletor `python tools/collect_browser_benchmark.py` e abrir `/?mode=arena&veh=11&var=stock&quality=balanced&benchmark=1&benchmark_resolution=720p&benchmark_specials=1`. A página de teste não salva o progresso obtido pelas entradas automáticas. Os eventos agendados de combate agora registram erros em vez de engoli-los silenciosamente.

## Continuação: controladores e restauração do estado

`nativeSpecialControllers.js` separa controle exclusivo de veículos da condução normal e da IA. Captura exige contato frontal, respeita outro capturador e não teleporta um alvo remoto. Morte do dono, troca de veículo e limpeza da arena liberam controles e restauram a escala do modelo. A suspensão reinicia ao liberar o veículo, preservando o impulso de ejeção. Hard Time pausa a atualização e o tempo de vida dos projéteis e restaura as velocidades guardadas, em vez de amortecê-las permanentemente. Os controles do jogador e a IA respeitam a paralisação. Collector e Compactor usam aproximação de combate de 5 m na IA.

A limpeza da arena também preserva geometria e materiais compartilhados dos GLBs nativos. Novos recursos: Rift Blade parte 2 e Hard Time partes 1/2, bancos stock/Hotrod, qualidades PS1/HD.

Esta continuação passou em 139 testes JavaScript, 17 testes Python, build de produção e verificação HTTP de 754 recursos. Os testes novos cobrem captura exclusiva, ausência de captura remota, ejeção, morte/interrupção, restauração visual, avanço com contato único, voo antes da paralisação, pausa de projéteis e preservação dos recursos compartilhados. Os números do teste de navegador na seção anterior pertencem à etapa anterior.

Teste de navegador desta continuação: 18 especiais ativados, zero erros capturados, 40,3 s, média 25,1 FPS na Intel HD Graphics 630, p95 52,7 ms e maior quadro 1020,1 ms. Resolução final adaptativa 1152×648. Há travadas longas na amostra; não é evidência de ganho de desempenho nem teste controlado de regressão contra a execução anterior. Relatório/captura: `assets_extracted/diagnostics/browser_benchmark_native_controllers.json` e `.jpg`. A ativação de todos os especiais não assegura que cada captura tenha encontrado um alvo; esses caminhos são cobertos pelos testes de controlador.

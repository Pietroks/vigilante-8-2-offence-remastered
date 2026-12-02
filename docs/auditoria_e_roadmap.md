# Auditoria Técnica & Roadmap — Vigilante 8: 2nd Offense Remake

### Especiais e IA — 01/12/2026

IA adaptada à física: frenagem antecipada, recuperação de derrapadas, busca de rotas ponderada, detecção de obstáculos à frente, perfis táticos e elenco variado no FFA. Nove especiais receberam correções parciais de lançamento/ativação com evidência nativa; os outros nove ainda estão pendentes. **A reprodução completa dos 18 especiais ainda não foi concluída.** Detalhes, limites e tabela por veículo em [especiais_e_ia.md](especiais_e_ia.md).

Validação: 130 testes JavaScript, 17 Python, build e 742 referências HTTP aprovados. Teste real de carga com 18 ativações: 30,4 FPS médios na Intel HD Graphics 630, sem erros capturados, alvo 720p adaptativo; não é certificação de fidelidade PS1.


### Validação real no navegador — 01/12/2026

Foi possível validar o jogo em execução apesar da falha de inicialização das ferramentas de controle do navegador. Um teste opt-in roda dentro da própria página local, aplica entrada de condução e coleta os quadros realmente renderizados. O coletor recebe o relatório somente em loopback. A GPU identificada pelo WebGL foi **Intel HD Graphics 630**, via ANGLE/Direct3D11. Veículo: **Tsunami stock**; modo **Remaster**, preset **Equilibrado**. Cada coleta teve 5 s de aquecimento e aproximadamente 25 s medidos. Não houve erros de execução ou de console capturados nessas três coletas.

| Coleta | Resolução efetiva | FPS médio | p95 do quadro | Maior quadro |
|---|---|---:|---:|---:|
| Painel, primeira execução | 439 × 901 | 49,9 | 31,3 ms | 401,4 ms |
| Painel, segunda execução | 439 × 901 | 53,2 | 30,5 ms | 196,6 ms |
| Renderizador com alvo 720p | 1280 × 720 → 1152 × 648 | 30,6 | 51,0 ms | 252,9 ms |

O alvo 720p foi aplicado ao renderizador e ao aspecto da câmera dentro do painel, sem redimensionar a janela do sistema. A resolução adaptativa caiu para 90% durante a terceira coleta. Portanto o resultado não equivale a 720p fixo, nem a uma medição em tela cheia. A primeira coleta usou uma versão do roteiro que também acelerava durante o aquecimento; as demais aqueceram paradas. Há variação de cena/combate entre execuções, e os testes não são um benchmark determinístico para comparar pequenas diferenças de desempenho.

Conclusão observada: o preset Equilibrado fica próximo de 30 FPS nessa GPU e nesse alvo de resolução, com picos de tempo de quadro que ainda merecem investigação. O resultado do painel estreito não sustenta promessa de 60 FPS em tela cheia. As médias de velocidade das três coletas ficaram em aproximadamente 49–54 km/h; houve movimento em 72–83% dos quadros, passando por aceleração, frenagem, curva, freio de mão e desaceleração. Capturas do canvas foram gravadas e inspecionadas, mas um roteiro automático e imagens isoladas não substituem avaliação subjetiva de dirigibilidade nem inspeção visual contínua de todos os veículos/mapas.

Relatórios locais (ignorados pelo Git): `assets_extracted/diagnostics/browser_benchmark_run1.json`, `browser_benchmark_run2.json`, `browser_benchmark_720p.json`; capturas `browser_benchmark_run2.jpg` e `browser_benchmark_720p.jpg` na mesma pasta. Dados de ambiente e resolução constam nos JSONs. O código do teste só é ativado em localhost com `benchmark=1`, não salva progresso obtido na condução automática e pausa a página de teste ao concluir/cancelar. O coletor não envia dados para serviços externos.

Reproduzir: iniciar `python tools/collect_browser_benchmark.py`, servir a build em `http://127.0.0.1:5173/` e abrir `/?mode=arena&veh=10&var=stock&quality=balanced&benchmark=1&benchmark_resolution=720p`. Manter a aba visível até o relatório; Escape cancela. `benchmark_resolution=720p` é opcional; sem ele a coleta usa o tamanho atual do painel. Reabrir o endereço normal para jogar sem o roteiro.

Validação do suporte ao teste: **118 testes JavaScript aprovados**, build de produção aprovada e 714 referências de recursos verificadas por caminho, capitalização e HTTP. Os testes do coletor de quadros verificam aquecimento, FPS real, inclusão de travadas e limite de armazenamento sem distorcer a contagem total.


### Carga por pneu, suspensão por veículo e câmera — 01/12/2026

A terceira etapa transforma a carga nos apoios em limites individuais de aderência. Antes, a suspensão limitava principalmente a tração pela contagem de rodas apoiadas. Agora a distribuição das forças das molas é combinada com uma transferência inercial longitudinal e lateral, dependente da altura estimada do centro de gravidade, entre-eixos e largura de apoio. O total disponível é normalizado à fração de contatos: rodas sem apoio não recebem carga, e a transferência não cria capacidade adicional de tração.

Cada pneu resolve sua própria elipse entre aceleração/frenagem e força lateral. Concentrar carga em um lado reduz a eficiência total por sensibilidade à carga. A frenagem usa distribuição maior na dianteira; o freio de mão atua na traseira e reduz sua aderência lateral. A saturação relativa dos eixos influencia a resposta angular da direção, diferenciando perda de frente e perda de traseira. O modelo continua preservando inércia e dissipação em curvas sem acelerador.

A personalidade dos 18 veículos passa a incluir coeficientes próprios de mola, amortecimento de compressão e de retorno, curso, resistência à rolagem, distribuição de frenagem e recuperação lateral. Esses coeficientes são derivados da massa, agilidade e dimensões nativas, com entre-eixos medido dos modelos do jogador quando disponível. Não são uma nova tabela de atributos originais nem dados reais de engenharia dos veículos: centro de gravidade e coeficientes são estimativas calibradas do remaster. Os atributos extraídos e a progressão continuam preservados. Hover mantém seu controle separado; apoios virtuais de quatro pontos continuam sendo usados na moto e em veículos sem rodas convencionais.

A câmera recebe um filtro vertical separado da suspensão, com pequena zona morta e resposta mais rápida no ar ou em grandes mudanças de altura. Isso reduz a transmissão de vibrações curtas sem esconder saltos; teletransportes e reinicializações reposicionam o filtro. A física permanece em passos fixos e a apresentação continua interpolada.

Estado dos seis pontos solicitados:

| Ponto | Implementação atual | Limitação prática |
|---|---|---|
| Inércia | Velocidade mundial independente do giro da carroceria; recuperação gradual | Resposta angular assistida para controle arcade |
| Pneus | Elipse por roda, sensibilidade à carga e saturação dos eixos | Sem modelo térmico ou composto de pneu |
| Suspensão/câmera | Quatro apoios, mola, compressão/retorno e filtro vertical de câmera | Chassi híbrido, não corpo rígido completo |
| Transferência de peso | Carga redistribuída afeta tração, frenagem e direção | Combina estimativa inercial com as forças da suspensão |
| Colisões | Massa, retângulos orientados, impulso no contato, atrito e giro | Sem deformação ou capotamento físico completo |
| Personalidade | 18 perfis distintos derivados dos dados e geometria disponíveis | Ajuste da sensação ao volante ainda exige teste visual |

Validação: **114 testes JavaScript aprovados**, build de produção aprovada e velocidades de equilíbrio recalculadas sem alteração dos resultados da etapa anterior (104–145 km/h padrão, aproximadamente 184–193 km/h com nitro, plano sem upgrades). Os 10 testes novos cobrem distribuição dianteira/traseira, simetria lateral, altura do centro de gravidade, rodas sem contato, conservação da carga total, elipse individual, freio de mão traseiro, autoridade da direção, 18 perfis distintos, manobras combinadas e filtragem da câmera a 30/60/144 Hz. Verificação HTTP dos recursos feita contra o servidor local. Sem novos passes gráficos ou bibliotecas; FPS e sensação de gameplay ainda não foram medidos no navegador.


### Suspensão, contato e impactos — 01/12/2026

Segunda etapa da modernização implementada. Jogador e rivais usam quatro pontos de contato com molas e amortecedores para mover verticalmente o chassi. O amortecimento considera a velocidade relativa ao terreno sob cada apoio, permitindo subir rampas sem frear artificialmente a variação de altitude. A posição e inclinação inicial se ajustam ao apoio quando o veículo nasce em terreno inclinado. Amostras de degraus fora do curso da suspensão não elevam o carro para cima de uma parede. Um limite de compressão e previsão de contato absorvem aterrissagens rápidas sem atravessar o piso.

A fração de apoios carregados limita a aderência, e a direção perde autoridade quando os apoios dianteiros estão no ar. Inclinação da carroceria e transferência de carga respondem à aceleração e às curvas. Foi removida a oscilação senoidal artificial de terreno; a carroceria agora se move pela resposta da suspensão. Os modelos com propulsores só recebem o pequeno movimento visual de flutuação quando os Hover Pods estão ativos.

As colisões entre veículos usam retângulos orientados derivados de dimensões nativas, separação proporcional à massa, folga vertical, impulso no ponto de contato e atrito tangencial. Batidas centrais tendem a retirar velocidade; impactos deslocados geram rotação. A rotação por impacto tem amortecimento separado da direção. O cenário mantém seus volumes e regras de passagem originais, recebendo resposta angular no ponto de apoio aproximado da carroceria. Dano de abalroamento mantém as regras existentes, mas não adiciona novamente o impulso genérico de dano. Armas mantêm seu knockback. Reinícios e portais limpam o histórico de suspensão e rotação residual.

Limites: modelo arcade híbrido, com suspensão vertical e inclinação amortecida em torno do apoio do terreno; não é um corpo rígido completo de seis graus de liberdade. Motocicleta e veículos sem rodas convencionais usam uma área virtual de quatro apoios para estabilidade. Não há simulação nova de equilíbrio de moto, deformação estrutural ou capotamento físico. O cenário ainda usa as consultas nativas de colisão existentes, não uma malha física nova.

Validação: **104 testes JavaScript aprovados** e build de produção aprovada. Novos testes cobrem conservação de momento e dissipação de energia em impactos centrais, rotação simétrica em impactos deslocados, resposta de massas diferentes, folga vertical, contatos já em separação, paredes, dano de abalroamento sem impulso duplicado, apoio estático sem oscilação, rampas e inclinação lateral, aterrissagem rápida, perda parcial de tração, exclusão de paredões, transferência de carga e os 18 veículos dirigindo sobre terreno ondulado com suspensão e pneus integrados. Sem passes gráficos nem bibliotecas novas; FPS e sensação ao volante ainda precisam de validação visual no navegador.


### Inércia e orçamento de aderência — 01/12/2026

Implementada a primeira etapa da modernização da dirigibilidade: a orientação do carro não gira mais o vetor de velocidade. A trajetória só muda com forças laterais finitas. A rotação tem resposta gradual conforme massa, agilidade nativa e entre-eixos. O entre-eixos do jogador usa a posição dos eixos do modelo quando disponível, com fallback nas dimensões nativas; rivais usam dimensões nativas. O modelo de aderência é compartilhado pelo jogador e pela IA.

Aceleração, frenagem e força lateral disputam uma elipse de aderência. Acelerar ou frear com os pneus saturados reduz a capacidade de corrigir a curva. O freio de mão reduz aderência lateral, permite derrapagem e não produz marcha à ré sozinho. Soltar o volante ou contraesterçar recupera a trajetória gradualmente. O modelo inclui uma aproximação de transferência longitudinal de peso que afeta a resposta da direção; a inclinação visual responde às acelerações filtradas em vez de apenas ao botão pressionado. Ainda não é suspensão física completa de quatro rodas, nem uma implementação nova de colisões com torque pelo ponto de impacto.

No ar, esterçar não redireciona a velocidade. Hover mantém sua propulsão e controle separados. Reinícios, teletransportes e trocas de modelo limpam a rotação residual. Upgrades de velocidade, aceleração e agilidade continuam ativos. Coeficientes são calibração do remaster, sem alegação de reproduzir unidades de física PS1 ou GTA V.

A velocidade de equilíbrio sem nitro continua em 104–145 km/h sem upgrades. Com o novo limite dos pneus, o nitro passa a aproximadamente 184–193 km/h nas mesmas condições. A tabela da seção abaixo foi atualizada e substitui os valores anteriores do nitro. `tools/report_vehicle_speeds.mjs` agora chama o mesmo integrador usado no jogo.

Validação: **87 testes JavaScript aprovados**, incluindo conservação/dissipação de energia em curvas sem aceleração, inércia no ar, aderência combinada, frenagem, marcha à ré, simetria de direção, recuperação de derrapagem, sequência de manobras para os 18 veículos e atualização real da IA nos modos PS1/remaster com rodas e marcas de pneus. As verificações anteriores de encostas também usam o integrador novo. Build de produção aprovada; teste visual de dirigibilidade e medição de FPS no navegador continuam pendentes. O modelo usa operações escalares, sem dependências ou passes gráficos adicionais.


### Dirigibilidade, encostas e câmera — 01/12/2026

O relato de subir montanhas sem resistência revelou gravidade limitada por um valor de inclinação truncado, torque sem perda de apoio em encostas e reposicionamento vertical ilimitado para a altura do terreno. A física agora considera os gradientes longitudinal e lateral, reduz a tração progressivamente em encostas de 28° a 48°, aplica gravidade na superfície e bloqueia saltos de altura incompatíveis com uma rampa. Isso vale para jogador e rivais; Hover Pods mantêm sua exceção de voo. Embalo pode levar o carro até parte de uma rampa, sem criar uma barreira invisível por ângulo. A velocidade vertical de apoio acompanha a variação efetiva de altura, substituindo o impulso para cima aplicado repetidamente em subidas.

A vibração artificial da câmera por velocidade foi removida; impactos ainda podem sacudi-la. Carro e câmera usam a mesma posição interpolada entre passos da física de 60 Hz, e a câmera é atualizada a cada quadro renderizado. Isso evita repetição de poses em monitores de frequência maior que 60 Hz. Os efeitos de suspensão do chassi foram preservados. O velocímetro continua em MPH; seu tooltip também mostra km/h.

Validação: **76 testes JavaScript aprovados**, incluindo rampas para os 18 veículos, perda de embalo, descidas, encostas laterais, degraus, exceção de hover, upgrades e interpolação a 144 Hz. Build de produção aprovada. A validação visual no navegador continua pendente devido à falha de inicialização da ferramenta de automação; não é uma medição de FPS nem uma avaliação de sensação ao volante.

Velocidades abaixo são o equilíbrio numérico em terreno plano, acelerador total, sem colisões nem hover. Não são limites rígidos: descidas podem acelerar mais. A coluna padrão não tem upgrades; a coluna nitro também não tem upgrades; a última usa velocidade e aceleração no nível 5 sem nitro. As relações entre atributos vêm do jogo original, mas as unidades e a curva de motor são calibradas para o remaster, não constantes PS1 decodificadas. Stock/Hotrod não altera sozinho essa curva; os níveis de salvage fazem a diferença.

Reproduzir: `node tools/report_vehicle_speeds.mjs`.

| Veículo | Padrão (km/h) | Nitro (km/h) | Salvage máximo (km/h) |
|---|---:|---:|---:|
| Wonderwagon | 125 | 191 | 150 |
| Thunderbolt | 141 | 188 | 165 |
| Dakota Stunt Cycle | 127 | 193 | 152 |
| Samson Tow Truck | 125 | 187 | 150 |
| Livingston Truck | 105 | 184 | 131 |
| Xanadu RV | 111 | 186 | 137 |
| Palomino XIII | 137 | 187 | 161 |
| El Guerrero | 131 | 188 | 156 |
| Blue Burro Bus | 105 | 185 | 132 |
| Excelsior Stretch | 127 | 187 | 152 |
| Tsunami | 145 | 193 | 169 |
| Marathon | 113 | 192 | 139 |
| Moon Trekker | 112 | 189 | 139 |
| Grubb Dual Loader | 104 | 185 | 131 |
| Chrono Stinger | 139 | 190 | 163 |
| Vertigo | 143 | 189 | 166 |
| Goliath Halftrack | 118 | 186 | 144 |
| Wapiti 4WD | 131 | 189 | 156 |


> **Meta do projeto:** **Arena Única — Meteor Crater (Route 66, Arizona)** com todas as mecânicas, itens, eventos, modos de jogo, carros, vozes e identidade do PS1 original. Outras arenas não serão implementadas; a paridade integral permanece uma meta a validar.
> **Fontes originais PS1 comparadas:** `extracted/SLUS_008.68` (USA), `extracted/QUEST.BIN`, `extracted/SHELL/VEHICLES.EXP`, `extracted/SHELL/POSES.TBL`, `extracted/LEVELS/ROUTE66.EXP`, `extracted/LEVELS/ROUTE66.DLL`, `extracted/SHARED/*.DLL`, `SHARED/*.XA`
> **Validação histórica:** os resultados de build/runtime nas fases abaixo descrevem verificações anteriores. Não constituem prova de paridade integral com o PS1; consulte a revisão atual abaixo.

## Revisões corretivas — 30/11 e 01/12/2026

### Teste do projeto e correções de estabilidade — 01/12/2026

#### Controles e carregamento

- **Retrovisor C:** o mesmo keydown alternava câmera livre e era usado como tecla mantida para olhar para trás. C fica reservado ao retrovisor; I alterna câmera, também indicado no botão.
- **Foco nos controles:** digitar/ajustar inputs e selects não dispara atalhos do jogo; Enter/Espaço em botões mantém a ação nativa sem atirar/frear. W/F ainda funcionam após clicar em Entrar na Arena, mesmo com o foco no botão. Ctrl/Alt/Meta, composição e atalhos já consumidos não são tratados como jogo.
- **Repetição de teclado:** manter uma tecla não alterna HD/PS1 ou Stock/Hotrod repetidamente nem dispara sucessivos carregamentos. As teclas mantidas de dirigir/atirar continuam registradas.
- **Parâmetro de veículo:** índices fracionários, não finitos e inválidos na URL passam por normalização inteira antes de acessar o manifesto. Valores negativos/maiores que o total continuam dando a volta na lista.
- **Carregamento de modelo:** identidade, variante, stats e áudio do carro ativo só mudam depois que o modelo chega. Falhas de pedidos antigos são ignoradas quando há seleção mais recente; pedidos atuais mantêm o carro anterior e mostram erro. Chamadas disparadas por botões/atalhos agora tratam rejeições; mensagens também aceitam eventos de erro sem `.message`.
- **Vídeos:** a rejeição tardia de `play()` de uma cena cancelada não sobrescreve o status da cena recém-escolhida.

#### Recursos e qualidade gráfica

- **Materiais:** instâncias clonadas registram seus nós e liberam os materiais próprios ao trocar veículo/recarregar cenário. Texturas/geometria do cache e materiais de armas anexadas depois permanecem preservados. Testes repetem 30 substituições e verificam descarte único dos materiais sem descartar os recursos compartilhados.
- **Propulsores:** geometrias e materiais dos efeitos criados em runtime são marcados e descartados antes de remover o carro; inclui pods do Tsunami. A operação é idempotente e não descarta texturas compartilhadas.
- **Túneis:** reaplicar materiais não cria outro material preto para portais que já possuem o material correto; a substituição inicial libera o anterior.
- **Inicialização:** a garagem aplica Equilibrado antes de iniciar os carregamentos, configurando DPR, FXAA e orçamento visual desde a abertura. Antes dependia de resize/troca de preset para substituir a configuração inicial DPR 1,25. O FPS inicial mostra um traço até existir medição, em vez de um 60 fixo.

#### Verificações executadas e limites

- **69 testes Node e 16 testes Python aprovados.** Build de produção aprovada; permanece o aviso de tamanho do chunk Three.js (~550 kB sem gzip), sem falha de compilação.
- **714 arquivos referenciados:** caminhos com capitalização exata para hospedagem Linux e HEAD HTTP com tamanho/tipo corretos, sem referência quebrada detectada. Bases de diretório usadas pelos loaders são excluídas da contagem. Comando reproduzível: `python tools/check_web_assets.py --url http://127.0.0.1:5173/`.
- **170 GLBs, 2.971 primitives e 3.524 imagens embutidas:** inspeção adicional de nós, comprimentos de atributos, intervalos de accessors, floats finitos e decodificação de texturas, sem erro detectado nesses checks. Isso não equivale a validar compilação dos shaders em uma GPU real.
- **Teste visual/FPS pendente:** tanto a ferramenta de navegador como o controle Windows falharam ao inicializar com `failed to write kernel assets` (erro 3). Não foram obtidos novos FPS, captura da interface em execução ou confirmação de dirigibilidade/shaders/reprodução no navegador nesta revisão. As correções se apoiam nos testes e revisão de código, e os arquivos foram verificados pelo servidor local.
- **Pendências funcionais conhecidas:** o porte integral dos outros 17 especiais, valores exatos de dano/tempo, menus e campanha completa continuam em andamento; uma build aprovada não comprova paridade com o PS1.

### Correção dos retratos e primeiro especial com lançamento restaurado — 01/12/2026

- **Correção da auditoria anterior:** `POSES.TBL` não contém apenas silhuetas. Cada registro inclui `u16 largura/altura`, TIM comprimido usado como matte, alinhamento de quatro bytes e um bitstream MDEC v2 com a imagem colorida. A exportação anterior parava no fim do TIM e perdia a camada de cor. Foram recuperadas as 55 imagens completas (três poses por piloto e a imagem indisponível), usando RGB do MDEC e luminância do matte como alfa. O manifesto agora aponta para `portrait_XX.png`, evitando reutilizar em cache as máscaras antigas `pose_XX.png`.
- **Mais apresentação original:** `OPTTABLE.TBL[0..17]` contém 18 folhas de rosto 32×96, cada uma com três quadros 32×32. A lista usa o quadro colorido e destaca a seleção com o quadro amarelo. `CHARSEL1.TBL[9..11]` fornece os painéis de Vigilantes/Coyotes/Drifters, agora usados atrás do retrato. A lista passa a carregar os pequenos rostos em vez de 18 figuras inteiras.
- **Biografias e especiais:** os registros 18..35 de `OPTTABLE.TBL` contêm idade, nome oficial do especial e biografia. Os 18 perfis são exibidos na garagem, com texto original em inglês; os nomes oficiais alimentam também o HUD de combate. Exemplos: Wheel O' Fortune, Super Invasion, Mega Collider, Collector, Compactor, Hard Time, Star Power, Hades Gate e Tribal Magic. Os nomes e descrições inventados foram retirados da tabela exibida ao jogador.
- **Torque / Wheel O' Fortune:** o evento 12 de `TBOLT.DLL` lança um projétil físico, não duas ondas de dano em área. `0x548/0x54C` seleciona a variante rara quando `(rand & 3) == 0`; `0x568..0x588` escolhe o root 3 normalmente ou root 2 na rara. `SLUS 0x80042478..0x80042488` lê o banco do carro atual; por isso foram exportados os modelos de COMMON[1] e HOTRODS[1], em PS1/HD. O runtime agora lança uma única malha nativa com velocidade herdada do carro e só aplica dano ao colidir. A variante rara mantém a proporção de impulso 96/64 observada no código. O som de impacto é amostra 4 do veículo na rara e SHARED[65] na normal (`TBOLT 0xEC..0x180`).
- **Limite do porte:** dano 66, velocidade 90 e duração de dois segundos são calibração explícita do remaster; não foram declarados constantes PS1. O mecanismo de lançamento, seleção e modelos foi recuperado, mas a reprodução integral da física, giro, dano e relógio nativos ainda está pendente. Os outros 17 efeitos especiais continuam em reconstrução. Direção moderna e atributos relativos não foram substituídos pela física antiga.
- **Correção complementar:** projéteis sem explosão agora respeitam a marca de finalização pesada, que antes era descartada na aplicação de dano.
- **Regeneração:** `python tools/extract_presentation.py` recompõe imagens, rostos, painéis, perfis e nomes; `python tools/remaster_combat_assets.py --specials-only` exporta os projéteis nativos sem refazer a arena inteira.
- **Verificação desta correção:** 61 testes Node, 16 testes Python e build de produção aprovados. Os testes verificam presença da camada MDEC, cores nos 54 retratos de pilotos, igualdade dos PNGs recompostos, quadros dos rostos, painéis, nomes oficiais e lançamento/impacto do projétil. HTTP 200 com os PNGs coloridos, ícones e painéis atualizados. Prévia das imagens inspecionada como arte extraída; sem nova validação visual da interface no navegador nem medição de FPS.

### Vozes, cenas e auditoria de áudio dos especiais — 01/12/2026

- **18 bancos XA, 108 falas:** três variações de vitória e três de derrota por piloto. Demultiplexação pelo file/channel ID dos subheaders XA, incluindo validação das cópias do subheader e rejeição de setores truncados. A rotina `SLUS 0x80013268..0x80013290` calcula `(random*3 >> 15)*2 + resultado`; o resultado fica em `gp+0x33`. Os canais pares são de vitória e os ímpares de derrota. Não são a narração dos briefings de `QUEST.BIN`.
- **Integração:** o término de Quest toca uma fala do resultado correto. Reinício, troca de veículo e retorno à garagem cancelam falas pendentes; música reduz de volume durante a fala e volta depois. Botões de prévia na garagem permitem ouvir as falas de vitória/derrota. Mute é respeitado durante a reprodução.
- **26 vídeos STR convertidos:** introdução, dois logos, oito demonstrações e 15 finais de pilotos. Os três pilotos bônus não têm arquivos de final próprios no diretório original. H.264/AAC mantém dimensão e taxa de quadros nativas. Nenhum final é disparado automaticamente por terminar Arizona: a campanha completa ainda não está implementada. As cenas ficam acessíveis em **Garagem → Cenas originais**.
- **Navegador:** vídeos sem `src` inicial e `preload=none`; apenas o catálogo e a mídia escolhida são solicitados quando necessários. O pacote completo acrescenta aproximadamente 93,1 MiB aos arquivos da build, sem download integral no início. A simulação e a renderização 3D param enquanto o diálogo das cenas está aberto; fechar libera o vídeo e restaura o áudio sem alterar preferências. O servidor de preview respondeu `206 Partial Content` para MP3/MP4, permitindo reprodução por intervalos.
- **18 overlays de especiais auditados para áudio direto:** `tools/audit_specials.py` identifica o callback de disparo (evento 12), percorre seus caminhos diretos e separa essas chamadas das de outros estados. IDs e wrappers de som conhecidos ficam registrados em `docs/native_specials_audit.json`, com SHA-256 do overlay. Exclui chamadas indiretas não resolvidas e não confunde o helper de atenuação `0x8001E7A8` com reprodução de som.
- **Correção do áudio dos especiais:** ao apertar o botão, o runtime usa somente as amostras do banco do veículo comprovadas no caminho de disparo. Antes tocava também sons de voo/impacto e os agendava com atrasos artificiais de 140 ms. Por exemplo, o Wonderwagon não toca mais a explosão compartilhada 66 no gatilho; Xanadu usa amostra 4 no disparo, e Grubb não mistura 3/4/6 como se fossem simultâneas. As chamadas de outros estados foram inventariadas, mas ainda precisam acompanhar a portabilidade dos efeitos nativos correspondentes. Essa auditoria não comprova danos, cadências ou o comportamento integral dos 18 especiais.
- **Correções de combate 3D:** explosões consideram a altura do jogador e das IAs; antes podiam atingir um carro muito acima/abaixo. Acerto explosivo direto no jogador agora usa dano integral como no alvo direto da IA, corrigindo uma assimetria do runtime. O laser também passou a usar inclinação e distância em 3D: antes atingia carros em outra altura e desenhava o feixe horizontal apesar da mira elevada. São correções da reconstrução, sem alegação de fórmula nativa decodificada.
- **Verificação:** 57 testes Node e 12 Python aprovados; build de produção aprovada, com aviso de tamanho do chunk Three.js. FFprobe validou os 134 arquivos convertidos e comparou dimensão/FPS dos 26 vídeos com os STRs. HTTP de catálogo e leitura parcial MP3/MP4 aprovados. A ferramenta de navegador falhou ao inicializar (`failed to write kernel assets`); não houve nova inspeção visual, reprodução ou medição de FPS no navegador.

### Combate e apresentação — 01/12/2026

- **Diretriz:** modernizar a dirigibilidade (peso, inércia, velocidade e controle), preservando os atributos relativos dos carros; recuperar combate e apresentação a partir dos originais, com melhorias gráficas. Alterações da física não são tratadas como falhas de fidelidade.
- **Erro comprovado de atributos corrigido:** os quatro ratings são bytes em offsets 44..47 do registro de 48 bytes. A instrução do menu original e seu laço de quatro atributos são conferidos pelos testes. Os dois extratores, manifesto, barras da garagem e normalização da física foram corrigidos. A massa permanece independente da blindagem.
- **WHAMMY corrigido:** sequências separadas por atacante, pontuação somente ao subir o número de armas distintas e janela medida em tempo da simulação. Antes, golpes da IA podiam completar um combo do jogador e cada bala seguinte repetia a recompensa. Janela de 2,6 s, multiplicador 1,35 e pontos ainda são regras reconstruídas, sem comprovação de equivalência ao PS1.
- **Apresentação extraída:** 55 silhuetas de `POSES.TBL` (três por piloto e uma indisponível), exportadas com pixels idênticos ao TIM. A primeira pose aparece na lista, cartão do piloto e briefing. Essa exportação estava incompleta: os retratos coloridos MDEC foram recuperados na correção descrita acima. As máscaras continuam disponíveis separadamente.
- **Trilha:** 15 títulos extraídos da tabela de ponteiros em `SLUS_008.68` RAM `0x800639B0` (arquivo `0x541B0`). A rotina em `0x8001D884` guarda o índice do título e soma 2 ao acessar o TOC do disco do jogo. Faixa 02 = V8 Theme, 03 = Boogie Fever, 04 = Return to Houston, até 16 = Future Two. Faixa 17 não tem título nessa tabela e recebe rótulo neutro. IDs/arquivos legados foram mantidos para não invalidar músicas já exportadas e preferências salvas. O uso da faixa 17 na garagem continua uma escolha do remaster.
- **Pipeline:** `python tools/extract_presentation.py` regenera silhuetas e metadados dos títulos sem recodificar MP3s. Corrigido também o caminho do CLI `mips_disasm.py`.
- **Verificação:** 46 testes Node, nove testes Python (incluindo integridade dos 55 PNGs e instruções MIPS de referência) e build de produção. Sem nova medição de FPS ou validação visual no navegador nesta revisão.

#### Pendências reais para fidelidade do combate e apresentação

- Os 18 overlays de especiais estão no disco, mas os nomes, cadências, danos, alcances e efeitos atualmente definidos em `VEHICLE_SPECIALS` não estão todos comprovados por decodificação. Recursos extraídos e receitas sonoras não demonstram equivalência do comportamento. Comparar cada overlay com os estados e projéteis do runtime antes de marcá-lo concluído.
- Armas comuns, combos, WHAMMY, escudos, WRECKED/TOTALED e consumo de munição ainda precisam de comparação com as rotinas nativas. Existem adaptações explícitas: dano da IA reduzido conforme alvo, power-up 1,5× na IA versus 2× no jogador, durações diferentes, HP normalizado e bônus Hotrod +15. Não são declaradas regras originais verificadas.
- XA/STR agora estão extraídos e integrados conforme a revisão acima: são falas de resultado e cenas. Sons SPU continuam separados. O encadeamento dos finais pela campanha completa e a apresentação original completa ainda estão pendentes.
- Menus e telas de resultado completos, configurações de partida, campanha e condições adicionais não decodificadas de Quest permanecem pendentes conforme os blocos abaixo. A interface atual continua sendo a do protótipo remasterizado; as silhuetas restauram parte da identidade original.

### Correções de progressão e Quest — 01/12/2026

- Corrigido o bônus de HP Hotrod perdido na troca de GLB: o cálculo é único e considera variante e blindagem, inclusive no respawn e na troca HD/PS1. Recarregar o modelo de um carro destruído não o ressuscita.
- Corrigida a blindagem sem limite: coletar Salvage após o nível 5 não acrescenta HP máximo indefinidamente.
- Corrigida a identificação dos campos da tabela nativa: instruções `0x8003CC70..0x8003CCAC` interpolam `u16[12]`/`u16[13]` usando a progressão de blindagem e chamam o setter `0x8003C404`. Os nomes canônicos são `hp_base`/`hp_armor_max`; os nomes antigos Stock/Hotrod ficam apenas como aliases legados. O runtime usa a proporção nativa mantendo a escala de HP do remaster; o bônus Hotrod +15 é uma regra explícita do remaster.
- Postos e prédios grandes não se reconstroem durante Quest. A contagem dos postos destruídos fica registrada até reiniciar a missão e não regride caso um nó seja restaurado. O FFA mantém a reconstrução normal.
- Save por veículo (`v8.vehicleProgress.v1`): Salvage, quatro upgrades, evolução Hotrod conquistada, conclusão e melhor tempo de Quest. A garagem mostra o progresso salvo. Saves inválidos ou armazenamento indisponível não interrompem a partida.
- `QUEST.BIN`: flags, palavras secundárias e referências adicionais não interpretadas agora são preservadas no manifesto. Seus papéis ainda não foram decodificados; não são implementados como perigos/coletáveis inventados. A regra atual dos Drifters verifica ausência de perseguição ativa, sem alegar comprovação de evasão anterior.
- Verificação desta revisão: 42 testes Node, seis testes Python e build de produção. A ferramenta de navegação ficou indisponível; não há nova validação visual desta revisão.

- Quest extraída para `arenaQuest.js`: objetivos por facção e IDs de objetos lidos de `QUEST.BIN`; 15 briefings oficiais e três pilotos bônus sem briefing.
- Vigilantes: duas maletas (IDs 10002/10003), proteção do Observatório e eliminação dos rivais. Coyotes: três bombas (IDs 10004/10005/10006), destruição dos dois postos e eliminação dos rivais. Drifters: dois galões (IDs 10000/10001), eliminação dos rivais e ausência de perseguição policial ativa ao concluir.
- Derrota por destruição do jogador; para Vigilantes, também por perda do Observatório. Vitória/derrota encerram a simulação da missão, sem respawn do jogador. Reinício reconstrói cenário e rivais; FFA mantém respawn.
- `frameTiming.js`: passo fixo de 1/60 s, FPS medido pelo tempo real, recuperação limitada a 250 ms em travamentos longos e pausa em abas ocultas.
- Materiais isolados por instância impedem dano/reparo de alterar templates em cache. Bloom redimensiona os render targets reais.
- Scripts resolvem caminhos a partir de `__file__`; dependências Python declaradas em `tools/requirements.txt`.
- 77 GLBs HD comprimidos sem perda: **107,13 → 84,52 MiB**. Conferência de 74 GLBs rastreados contra o Git confirmou 2.583 imagens com pixels idênticos e geometria, hierarquia e materiais preservados. Compressão reduz download/disco, não a memória de texturas descomprimidas na GPU.
- JavaScript da aplicação separado das bibliotecas Three.js. O núcleo Three.js ainda possui chunk de aproximadamente 550 kB minificado, acima do aviso padrão de 500 kB do Vite.
- Música da arena: playlist embaralhada, avanço automático ao terminar a faixa, sem repetição até completar o ciclo e seletor sincronizado. A garagem mantém tema próprio em loop.
- Verificações atuais: 33 testes Node de regressão, cinco testes Python de pipeline e inspeção de garagem/arena no navegador. Medidas de FPS dependem da máquina, preset e carga de combate.

### Equilíbrio gráfico para navegador — 30/11/2026

- Ajuste de 01/12/2026 para vídeo integrado: o padrão **Equilibrado** prioriza nitidez com orçamento de aproximadamente 30 FPS, sem supersampling, resolução adaptativa limitada a 90–100% e teto de 2,07 milhões de pixels. A 30 FPS não reduz resolução; só reduz após janelas médias acima de 36 ms. Não é limitador de FPS nem garantia de desempenho. HUD na resolução da tela e FXAA preservado.
- Sombras próximas mantidas a 20 Hz no Equilibrado/Médio; Bloom preservado, GTAO e segunda cascata reservados ao Ultra. Veículos mantêm materiais físicos; cenário nativo usa PBR Standard.
- Props opacos repetidos são renderizados com instancing; transparências permanecem individuais. Visibilidade, movimentação, destruição e respawn continuam vinculados aos nós originais.
- Luzes de explosão têm orçamento por preset e quantidade estável. Faróis mantêm registro estável de dia/noite, evitando novas variantes de shaders a cada transição. Emissões cosméticas distantes são limitadas e densidade depende do preset.
- Partículas cosméticas/decalques atualizam uma vez por quadro; HUD até 30 Hz e radar 20 Hz. Física/regras continuam a 60 Hz. Consultas de projéteis usam índice espacial; decks elevados são filtrados em cache.
- Equivalência das colisões otimizada/original conferida em **9.840 consultas** de altura, posição, padding e objetos desabilitados. Testes também cobrem destruição/respawn dos props instanciados e limites da resolução adaptativa.
- Perfil no navegador: amostra inicial Alto em 1280×720 apresentou 27 FPS e cerca de 626 chamadas/quadro; uma amostra de produção Equilibrado apresentou 32 FPS, cerca de 488 chamadas e render interno 1049×590. São amostras indicativas de combate variável, não benchmark determinístico nem garantia universal de desempenho. Um limite inicial de escala mais baixo foi rejeitado por suavizar demais a imagem.
- Painel **Menu / Mapa → Diagnóstico de desempenho** expõe médias, p95, chamadas e resolução interna. `cpuMs` mede tempo decorrido do trabalho/submissão no frame, não tempo puro de GPU. Para comparar, fixe viewport, piloto e preset e aguarde a compilação inicial dos shaders.

Os itens históricos de Quest genérica na Fase B foram substituídos pelas regras acima. Permanecem no roadmap os outros modos de partida, persistência de progresso e retratos/vozes; esta revisão não os declara concluídos.

---

## Resumo do Estado Atual (Já Implementado)

- [x] **18 veículos extraídos + variantes Stock/Hotrod** (36 GLBs PS1 + 36 GLBs HD com PBR e rodas corretas, incluindo as 6 rodas do #13 *Grubb Dual Loader*).
- [x] **Arena Meteor Crater (Route 66) fiel ao `ROUTE66.EXP`** (terreno, estradas, 226 objetos, colisão nativa 3D OBB/Convex, portais de túnel da mina, eventos da fase).
- [x] **Áudio extraído dos binários originais** (VAGs do `SLUS_008.68`, `ROUTE66.DLL` e `SHARED/*.DLL`, CD-DA, motor 4 marchas, efeitos individuais dos 18 veículos).
- [x] **Pilar 3 — Iluminação & Pós-Processamento Next-Gen:** GTAO, Dual-Cascade Sun Shadows (Pseudo-CSM), God Rays volumétricos, Heat Haze, onda de choque refrativa, marcas de pneu/crateras persistentes (`arenaDecals.js`) e ciclo dinâmico de horário (`L`).
- [x] **Pilar 4 — Cenário Vivo & Marcos High-Poly (`arenaLivingWorld.js`):** Observatório com cúpula mecânica, Posto 66 com 6 bombas em reação em cadeia, Donut Shop, 66 Drive-In com feixe volumétrico real da cabine até a tela, vegetação/rochas/tumbleweeds instanciados, faróis IES realistas e luzes policiais.
- [x] **Pilar 5 — Explosões Volumétricas & Física de Partículas (`arenaVfxNextGen.js`):** Bolas de fogo piroclásticas 3D, pool de 6 PointLights com flicker, 700 faíscas com quique físico no solo, 240 brasas térmicas, 180 plumas de fumaça sombreadas pelo sol/fogo, domos de choque Fresnel e estilhaços flamejantes.
- [x] **Fase A — Pacote de Correções Críticas vs PS1 Original (A1–A7)** — *concluída e verificada em navegador + `npm run build`!*
- [x] **Fase B (B1–B5 + B6 OST Completo 16 Faixas CD-DA)** — *concluída e verificada em navegador (`0` erros) + `npm run build`!*
- [x] **Fase C — Pilares Next-Gen Restantes (Pilares 1, 2 e 6)** — *suspensão independente nas 4/6 rodas, dano progressivo + peças voando, kill-cam slow-mo, hit-markers/dano flutuante, presets gráficos e seletor das 16 faixas CD-DA concluídos e verificados!*
- [x] **Otimização de Performance GPU/CPU (Pacote 1)** — *redução de ~40 para ≤6 luzes dinâmicas, sombra única `1024²` otimizada, GTAO opcional (off por padrão), Bloom meia-resolução, `MeshStandardMaterial` nos marcos, Radar 20 Hz e contador de FPS ao vivo!*
- [x] **IA Tática dos Inimigos & Viaturas** — *máquina de estados de 6 estados (`pursue`, `standoff`, `ram_charge`, `attack_run`, `disengage`, `unstuck`), 3 arquétipos (`brawler`, `skirmisher`, `gunner`), freio/ré reais, sensores de obstáculos, LoS e Roadkill Mines!*
- [ ] **Fase D — Meta Definitiva Meteor Crater 100% Completa (Blocos 1, 2 e 3)** — *próxima meta ativa abaixo!*

---

## ✅ Fase A — Bugs & Divergências Críticas vs PS1 Original (CONCLUÍDA)

### A1. Atributos dos 18 carros lidos nos offsets reais do `SLUS_008.68` + física diferenciada
- [x] A extração antiga foi substituída na revisão de 01/12/2026: os quatro atributos são bytes separados em offsets 44..47. A interpretação anterior como campos de 16 bits estava incorreta; massa e durabilidade são campos independentes.
- [x] Criado helper único `getNormalizedVehicleStats(rawStats)` em `web/src/arenaCombat.js` e aplicado em `web/src/main.js` (velocidade de equilíbrio `~73 MPH` no *Grubb* até `~110 MPH` plano / `121+ MPH` com turbo no *Tsunami*; aceleração de arrancada real do *Livingston* até o *Marathon* EV; agilidade de esterço e aderência lateral por *Avoidance*).
- [x] Aplicados `Armor` (`78 HP` *Dakota* → `83 HP` *Tsunami* → `160 HP` *Livingston Truck*), `Mass` (`0.55` → `2.00` com transferência real de impulso e dano recíproco em abalroamentos Jogador↔IA e IA↔IA) e `Avoidance` (resistência a lock-on e curva de mísseis teleguiados) para jogador e bots IA em `web/src/arenaCombat.js`.

### A2. Hardpoints originais de armas restaurados nos 4 veículos faltantes
- [x] Restaurados todos os **8 sockets nativos do `COMMON.EXP` / `HOTRODS.EXP`** (tanto `upgraded` quanto `stock`) para `#02 Dakota Stunt Cycle`, `#10 Tsunami`, `#12 Moon Trekker` e `#16 Goliath Halftrack` no `web/public/assets/vehicles/manifest.json` (`0` veículos faltando).
- [x] Blindado `tools/remaster_vehicles.py` para sempre carregar `manifest.json` existente e preservar o campo `hardpoints` em reconstruções futuras (`--only` ou completas).

### A3. Áudio 3D do projetor do 66 Drive-In (`R66[6]`, `ROUTE66.DLL 0x5018`) restaurado
- [x] Adicionado `theatre_info.booth_pos = [-105.42, -5.88, 57.89]` em `tools/remaster_arena.py` e `web/public/assets/arenas/route66/arena.json`.
- [x] Adicionado fallback automático em `web/src/arenaAudio.js` buscando `kind === "Projectionbooth"` em `destructible_props`, garantindo que o som do projetor sempre toque perto da cabine enquanto ela estiver de pé.

### A4. Plataformas `CraterPlatform` agora são dirigíveis (acesso aos 2 Especiais Verdes)
- [x] Adicionado `"CraterPlatform"` em `CLEAR_COL_ON_DESTROY_NAMES` no `tools/remaster_arena.py` e aplicado `clear_col: true`, `propNode` nas 12 caixas de colisão e `drivableDeck: true` nos 2 pisos de observação (`y = 3.62m`, alinhado exatamente à borda da cratera) em `web/public/assets/arenas/route66/arena.json`.
- [x] Implementado `sampleDrivableDeckHeight(wx, wz, refY, meta, disabledNodes)` e bypass suave da quina do piso em `web/src/arenaCollision.js`, sem afetar a passagem por baixo de outdoors ou do teto do Posto 66.
- [x] Integrado suporte a piso elevado em `sampleArenaHeight(wx, wz, refY)` (`web/src/main.js`), na física dos bots IA (`web/src/arenaCombat.js`) e nos rastos de pneu (`web/src/arenaDecals.js`). Se a `CraterPlatform` for destruída, o deck e suas colisões somem junto.

### A5. Integração dos 18 SFX nativos do PS1 restantes com controle de throttle/mixagem
- [x] Todos os 18 efeitos restantes de `audio_manifest.json` conectados em `web/src/arenaAudio.js`, `web/src/arenaCombat.js` e `web/src/main.js` com `minGapMs` dedicados para enriquecer o áudio sem poluir o mix:
  - **Explosões variadas:** `blast_0`, `blast_1`, `blast_heavy`, `blast_huge` e `fire_blast` (Brimstone/fogo) dentro de `playExplosion()`.
  - **Combate & Estado:** `wreck_sizzle` (ao entrar em *WRECKED*), `metal_hit`, `ricochet_hit` (escudo ativo e tiros em prédios), `hit_confirm` (feedback sutil 2D ao acertar inimigo), `mortar_bounce` (impacto do Sky Hammer) e `whip_crack` (combos secretos).
  - **Colisão & Direção:** `heavy_slam` (colisões fortes `>= 18`), `scrape_0`/`scrape_1` (raspagem lateral em paredes e carros), `tire_burnout` (arrancada com turbo em baixa velocidade) e `debris_bounce` (quique de moedas *Salvage* e destroços de prédios).
  - **Água (futuras arenas):** `water_splash_0`/`water_splash_1` expostos em `playWaterSplash()` prontos para fases aquáticas da Fase B6 (Route 66 é deserto seco).

### A6. Remoção de alocações por frame (GC) e limpeza de código morto
- [x] Substituídos os dois `new THREE.Vector3(...)` por frame da câmera chase em `web/src/main.js` por vetores reutilizáveis (`_chaseTargetPos`, `_chaseTargetLook`).
- [x] Removida a função morta `buildArizonaSkyDome` em `web/src/main.js` e removida a chave legada vazia `"colliders": []` em `tools/remaster_arena.py` e `arena.json`.

### A7. #10 Tsunami — Hover/Ski Pods dianteiros com brilho ciano animado
- [x] Adicionados emissores volumétricos ciano de perfil baixo + halos de colchão de ar sob os pods dianteiros esquerdo/direito (`x = ±1.18..1.24`, `z = 1.66..1.98`, medidos diretamente nos vértices dos GLBs `upgraded` e `stock`) + luz ciano suave em `web/src/main.js` no modo **Remaster HD**, respeitando a roda motriz traseira única (`wheel_rl_12`).

### Verificação Final da Fase A
- **Build de produção (`npm run build`):** `✓ built` com `0` erros.
- **Verificação ao vivo no navegador (`http://127.0.0.1:5173/`, `0` erros de console/WebGL/HTTP):**
  - Garagem `#10 Tsunami`: `Top Speed 100%`, `Accel 98%`, `Armor 23%`, `Avoid 60%`, hover-pods ciano visíveis sem atravessar o chão.
  - Garagem `#02 Dakota Stunt Cycle`: `Armor 18%`, `Avoid 88%` (corrigido!).
  - Garagem `#04 Livingston Truck`: `Armor 100%`, `Accel 18%` (corrigido!).
  - Arena `#10 Tsunami`: `#hud-armor-val = 83`, aceleração com turbo atingindo `121 MPH` em ~2,5s (ativando radar da Highway Patrol).
  - Arena `#04 Livingston Truck`: `#hud-armor-val = 160`.
  - *(Nota: durante a inspeção do screenshot foi detectado e corrigido um bug extra em `arenaCombat.js`: `this.getVehicleManifest?.()` → `this.getManifest?.()`, que fazia o HP do jogador cair no fallback `118` em vez do HP real por carro.)*

---

## ✅ Fase B — Fidelidade ao PS1 Original (CONCLUÍDA PARA METEOR CRATER)

Recursos autênticos de *Vigilante 8: 2nd Offense* extraídos de `SLUS_008.68`, `ROUTE66.EXP`, `QUEST.BIN` e `SHARED/*.DLL`:

- [x] **B1. Mecânicas únicas para todos os 18 Especiais (`SHARED/*.DLL`):** Reconstruído `executeUniqueSpecial()` + motor de efeitos persistentes (`activeSpecialFX`, `scheduledEvents`, `spawnLightningFX`, `spawnHazardPool`) em `web/src/arenaCombat.js` — agora cada um dos 18 carros possui assinatura própria:
  - `#00 Wonderwagon` (*Tantrum Gun*: rajada cadenciada de 6 foguetes), `#01 Thunderbolt` (*Bass Quake*: pulso sísmico duplo que capota), `#02 Dakota` (*Sidecar Rocket*: arrancada flamejante + 3 foguetes tandem), `#03 Samson` (**Steel Hook**: cabo magnético 3D que puxa e arremessa o rival pelo ar), `#04 Livingston` (*Rolling Thunder*: 3 tiros pesados cadenciados), `#05 Xanadu RV` (**UFO Tractor Beam**: feixe verde volumétrico que levita o rival a +11m e o derruba no chão), `#06 Palomino XIII` (*Super Laser*: feixe perfurante multi-alvo), `#07 El Guerrero` (*Lemming Swarm*: 5 mísseis em arco mergulhando de cima), `#08 Blue Burro Bus` (*Smog Check*: anel incendiário + nuvem tóxica persistente), `#09 Excelsior` (**Lightning Bolt**: raio 3D zigue-zague com salto em cadeia para 2º rival), `#10 Tsunami` (*Riptide Wave*: 3 ondas frontais de knockback), `#11 Marathon` (*Photon Pulse*: 6 pulsos elétricos alternados esquerda/direita), `#12 Moon Trekker` (**Lunar Gravity**: domo Zero-G púrpura que faz rivais flutuarem girando antes de colapsar), `#13 Grubb` (*Scrap Cannon*: chuva de 6 bombas incendiárias), `#14 Chrono Stinger` (**Time Warp**: bolha temporal expansiva de 34m que desacelera rivais e projéteis + boost), `#15 Vertigo` (*Disruptor Ring*: 3 anéis sônicos sequenciais), `#16 Goliath` (*Brimstone Rail*: railgun hipersônico com recuo físico no tanque), `#17 Wapiti` (*Tomahawk Blade*: 2 lâminas de plasma convergentes em curva).
- [x] **B2. Todos os 18 Combos Secretos (3 por arma — `[V]`, `[B]`, `[Z]`):** Expandido `WEAPONS_DB` e `_executeWeaponCombo()` em `web/src/arenaCombat.js` + controles `[V]` / `[B]` / `[Z]` e hint ao vivo em `web/src/main.js` e `web/index.html`:
  - *Bull's Eye:* **Rocket Salvo** (`V`) • **Stampede** (`B`) • **Buckshot** (`Z`)
  - *Interceptor:* **Missile Swarm** (`V`) • **Afterburner** (`B`, propulsão jato + explosão traseira) • **Halo Decoy** (`Z`, flare orbital que desvia mísseis teleguiados inimigos!)
  - *Bruiser:* **Cow Puncher** (`V`) • **Bull's Eye Blast** (`B`, disparo sniper hipersônico) • **Ricochet** (`Z`, projétil que quica 2× no terreno/paredes)
  - *Sky Hammer:* **Turtle Turnover** (`V`) • **Crater Maker** (`B`, cratera sísmica de 22m) • **Air Strike** (`Z`, chuva aérea de 5 morteiros sobre o alvo)
  - *Roadkill:* **Cactus Patch** (`V`) • **Magnetic Mine** (`B`, minas magnéticas que perseguem rivais) • **Bear Hug** (`Z`, mina-armadilha que puxa, desacelera e capota)
  - *Brimstone:* **Fire Wall** (`V`) • **Oil Slick** (`B`, poça de óleo persistente que roda perseguidores) • **Flame Wheel** (`Z`, onda rolante de 7 bolas de fogo)
- [x] **B3. Transformação real dos Hover Pods (`I_Hover` — 18s de voo):**
  - Coletar qualquer um dos 3 `hover` pods de `ROUTE66.EXP` (ou bônus surpresa de Caixa Marrom `?`) ativa `hoverTimer = 18s` em `arenaCombat.js`, com badge ciano `#badge-hover` no HUD (`web/index.html`, `style.css`).
  - Em `web/src/main.js`, as rodas dobram horizontalmente (`rotation.z`) em propulsores Hover com 4 jatos ciano (`hoverPodRig`) + som de propulsor; o carro flutua suavemente sobre o terreno e **segurar `Espaço` sobe até +19m**, permitindo sobrevoar a cratera e alcançar os galões elevados da Mesa Sul!
- [x] **B4. Modo Quest — Meteor Crater + Navegação da IA pelas estradas (`RSEG`/`JUNC`):**
  - Exportados em `tools/remaster_arena.py` e `web/public/assets/arenas/route66/arena.json`: todos os objetos reais de Quest (**4 `Q_GasCan`**, **6 `Q_Bomb`**, **13 `Meteor_small`**) e o grafo conectado das estradas (**89 nós / 85 arestas** gerados dos 25 `RSEG` splines originais).
  - Implementado BFS `_computeRoadWaypoint()` em `web/src/arenaCombat.js` para os bots IA seguirem Route 40 e a borda da cratera quando o alvo está distante (`> 52m`), evitando ficar presos atrás de prédios.
  - Implementado botão `★ QUEST` no topo da arena + cartão de objetivos `#quest-card` (`web/index.html`, `style.css`, `main.js`) com beacons 3D + diamantes pulsantes no radar, chuva periódica de meteoros nos 13 pontos reais `Meteor_small`, proteção do Observatório, eliminação sem respawn infinito dos rivais e cronômetro de conclusão `MM:SS` (`+5000 PTS`).
- [x] **B5. Evolução visual em tempo real via Salvage (Stock Lv.1 → Hotrod Lv.2):**
  - Ao jogar com veículo `Stock (Lv.1)` e coletar **4 moedas amarelas de Salvage**, `onSalvageHotrodEvolve` em `arenaCombat.js` + `main.js` troca o chassi 3D ao vivo para **Hotrod (Lv.2)** com onda de choque dourada, faíscas, som `ui_upgrade_car` e `+15 HP max` sem perder posição, velocidade ou armas!
- [x] **B6 (Parte 1 — Trilha Sonora Completa do Disco Original):** Extraídas e masterizadas **todas as 13 faixas CD-DA restantes (`Track 04..16`)** em `tools/remaster_audio.py` → `web/public/assets/audio/music/` + `audio_manifest.json`, totalizando **todas as 16 faixas oficiais da trilha PS1** selecionáveis ao vivo pelo menu da arena (`#sel-ost-track`) ou botão `⏭`.
- *(Nota de Escopo: as outras 17 arenas de `extracted/LEVELS/` ficam **fora de escopo** por decisão do projeto — todo o esforço foca em tornar **Meteor Crater / Route 66** 100% completa na **Fase D** abaixo.)*

### Verificação Final da Fase B (B1–B5 + B6 OST)
- **Build de produção (`npm run build`):** `✓ built` com `0` erros.
- **Verificação ao vivo no navegador (`http://127.0.0.1:5173/?veh=0&mode=arena`):**
  - `0` erros de console/WebGL/HTTP (após corrigir ordem de declaração da variável `pulse` em `drawRadar()`).
  - Modo Quest ativado via `★ QUEST ON`: cartão `#quest-card` visível e atualizando (`0/4` Galões, `0/6` Bombas, `Observatório: PROTEGIDO`, `0/4` Rivais, cronômetro `00:01`+), feixes 3D e diamantes dourados/vermelhos pulsantes no radar, barra `V/B/Z 3 COMBOS` visível no HUD de armas.

---

## ✅ Fase C — Evolução Remake Next-Gen (CONCLUÍDA — Pilares 1, 2 e 6)

- [x] **Pilar 1 — Suspensão Independente nas 4/6 Rodas + Peso Real:**
  - Capturado `wheelSusp` individual por roda (incluindo as 6 rodas do `#13 Grubb Dual Loader` e pivôs dianteiros `steer_*`) em `setupVehicleRig()` (`web/src/main.js`).
  - Simulação mola-amortecedor de chassi (`c.suspY`, `c.suspVel`) escalada pela massa real (`SLUS_008.68` `u16[21]`): compressão realista ao pousar de saltos na cratera, ondulação off-road, inclinação/mergulho de freio proporcional ao peso, extensão (*droop*) das rodas no ar e curso independente por roda acompanhando o terreno/deck sob cada pneu!
- [x] **Pilar 2 — Dano Visual Progressivo & Peças Desprendíveis:**
  - Implementado `_updateChassisDamageVisual()` em `web/src/arenaCombat.js`: lataria escurece/chamusca progressivamente com aumento de aspereza (`roughness`) abaixo de 72% HP e brasa incandescente abaixo de 28% HP / *WRECKED*, restaurando a pintura original ao reparar no Posto 66 ou com Chave Inglesa!
  - Implementado `spawnCarPartBurst()` com geometrias reutilizáveis (capôs, para-choques cromados, portas tortas, calotas) voando girando com física e chamas em golpes pesados (`>= 18` dano), *WRECKED* (3 peças) e *TOTALED* (5–6 peças).
- [x] **Pilar 6 — Polimento de Câmera, HUD & Qualidade de Vida:**
  - **Kill-Cam Slow-Mo opcional no *TOTALED*:** dilatação temporal cinematográfica `0.28×` por `0.68s` + vinheta `#killcam-vignette` (ativável em `#chk-killcam`).
  - **Hit-Markers + Dano Flutuante:** crosshair X `#hit-marker-x` e números `-28` / `WHAMMY!` projetados em tela sobre o alvo atingido (ativável em `#chk-hitmarkers`).
  - **Presets Gráficos (`Alto` / `Médio` / `Desempenho`):** controle ao vivo de DPR, GTAO, sombras e Bloom via `applyQualityPreset()` em `web/src/main.js`.
  - **Seletor Completo das 16 Faixas CD-DA (OST):** dropdown `#sel-ost-track` sincronizado com `arenaAudio.js` (`selectTrackById`) e botão `⏭`.

### Verificação Final da Fase C + 16 Faixas OST
- **Build de produção (`npm run build`):** `✓ built in 6.26s`, `0` erros.
- **Verificação ao vivo (`http://127.0.0.1:5173/?veh=13&mode=arena` — `#13 Grubb Dual Loader` 6 rodas):**
  - `0` erros de console/WebGL/HTTP; todas as `16` faixas CD-DA carregadas em `#sel-ost-track`; `#chk-killcam`, `#chk-hitmarkers` e `#quality-preset-row` ativos; suspensão 6 rodas e dano visual progressivo validados em combate ao vivo (`ARMOR 146`, `SCORE 55`).

---

## ✅ Otimização de Performance GPU/CPU — Pacote 1 (CONCLUÍDO)

- [x] **Corte de ~40 luzes permanentes → máximo 6 luzes reais na cena:**
  - `arenaVfxNextGen.js`: pool de explosões enxugado de `6 → 3` `PointLight`s e orçamento de partículas balanceado (`420` faíscas, `140` brasas, `110` fumaças, `32` estilhaços sem `castShadow`).
  - `arenaEvents.js`: removidas as `9` luzes permanentes das 3 viaturas policiais + `1` luz da Formiga Gigante — viaturas em perseguição próxima usam o pool `nextGenVfx.flashLight()` sob demanda (custo zero de shader quando ociosas).
  - `arenaCombat.js`: removidos `3` `PointLight`s das caixas verdes e `4` `aiHeadLight`s das IAs (substituídos pelos sprites/halos emissivos) e `blastLight.visible = false` no modo HD.
  - `arenaGraphics.js` & `arenaLivingWorld.js` & `main.js`: removidos `hoodFill`, `brakeLight`, `4` luzes de marcos noturnos, `chamberLight`, `2× canopyLight`, `cinemaSpot` e `hoverPodLight` (mantidos os 2 `SpotLight`s reais dos faróis IES do jogador à noite e emissivos/feixes volumétricos nos marcos).
- [x] **Eliminação de 2+ passagens inteiras da cena por frame:**
  - **GTAO desligado por padrão** (`gtaoEnabled: false`, ativado no preset **Ultra** ou manualmente em `#chk-gtao`, e otimizado para `6` samples + `4` PD samples).
  - **Sombras 8× mais leves:** cascata única `1024×1024` (`±88m`, `PCFShadowMap`) no padrão **Alto** (`arenaSunFarLight` desligado fora do **Ultra**), e `castShadow = false` nos **624 arbustos, pedregulhos e cactos** instanciados em `arenaLivingWorld.js`.
- [x] **Fill-rate, Shaders & CPU:**
  - `dpr` padrão travado em `<= 1.25`, `antialias: false` no backbuffer (usado via `EffectComposer`), `UnrealBloomPass` em **meia-resolução (`0.5×`)**.
  - Trocados `9` `MeshPhysicalMaterial` de marcos em `arenaLivingWorld.js` por `MeshStandardMaterial`.
  - Radar 2D (`drawRadar`) reduzido de 60 Hz → **20 Hz** + contador de **FPS ao vivo (`#hud-fps`)** + 4 presets (**Ultra / Alto / Médio / Leve**) no menu da arena.
- [ ] **Pacote 2 (Opcional Futuro — Tamanho de Download & VRAM):** recomprimir texturas PNG 4× dentro dos GLBs HD (`props_hd.glb` 22 MB, `terrain_hd.glb` 14 MB, `roads_hd.glb` 6 MB, carros) para WebP/JPEG otimizado (~75% menores).

---

## ✅ IA Tática dos Inimigos & Viaturas Policiais (CONCLUÍDO)

- [x] **Fim do bug de orbitar em círculos ao redor de alvos parados (`arenaCombat.js`):**
  - Removido o offset fixo `±0.72 rad` que prendia as IAs em órbita circular de ~16 m fora do próprio cone de tiro (`0.48 rad`) quando o jogador parava.
  - Corrigido bug em `_computeAutoAimAngles()` onde `target === "player"` (string) gerava `NaN` na mira balística (morteiros/canhões das IAs agora compensam gravidade, elevação e velocidade real do jogador).
- [x] **Máquina de Estados Tática (6 estados) + 3 Arquétipos baseados no `SLUS_008.68`:**
  - Arquétipos derivados dos stats reais do carro: **`brawler`** (armadura/massa alta — investidas de colisão + combate próximo), **`skirmisher`** (velocidade/agilidade alta — ataques em movimento e flanqueamento) e **`gunner`** (combate tático balanceado).
  - Estados: **`pursue`** (interceptação preditiva + grafo de estradas 89 nós), **`standoff`** (freia na distância ideal `19.5–36.5 m`, dá ré se ficar perto demais ou manobra de 3 pontos se estiver de costas e descarrega armas direto no alvo parado), **`ram_charge`** (investida reta em velocidade máxima com dano de colisão corrigido para o agressor, seguido de break-off), **`attack_run`** (perseguição em movimento com lead preditivo dentro do cone de tiro), **`disengage`** (afastamento limpo + meia-volta para nova passagem) e **`unstuck`** (marcha ré automática com volante invertido ao travar em paredes/pedras).
- [x] **Física de Freio/Ré, Sensores de Obstáculos, Linha de Visão & Minas:**
  - Adicionada física real de frenagem ativa (`-32 m/s²`), marcha ré (`-11.5 m/s`), polaridade correta de esterço em ré e brilho de luz de freio nas lanternas traseiras das IAs.
  - Sensores frontais (`_probeAIObstacles` a 10 Hz) para desviar de prédios/rochas/penhascos, separação anti-aglomeração entre IAs, verificação de linha de visão (`_hasLineOfSight`, com Morteiro disparando por cima de paredes), escolha de arma por alcance e uso real de **Roadkill Mines** (`_tryDropAIMine`) em perseguições e recuos.
  - Viaturas da Highway Patrol (`arenaEvents.js`) também receberam freio ativo, recuo pós-colisão (`disengageTimer`) e ré automática (`unstuckTimer`).
- [x] **Verificação ao vivo:** `npm run build` (`✓ built in 9.36s`, `0` erros) e teste com carro parado em `http://127.0.0.1:5173/?veh=0&mode=arena` (`0` erros de console/WebGL/HTTP; Thunderbolt fechou a `27 m` de frente na Route 40, freou alinhado e explodiu o jogador de `ARMOR 100 → 63` em ~14 s com `30 FPS`).

---

## 🎯 Fase D — Meta Definitiva: Meteor Crater (Route 66) 100% Completa (PRÓXIMA META)

> **Diretriz:** Não adicionar outras arenas — concentrar 100% do polimento e fidelidade nesta única fase (**Meteor Crater / Route 40, Arizona**), cobrindo todos os modos de jogo, regras de inimigos, itens/eventos de `ROUTE66.EXP`, missões de `QUEST.BIN`, progressão e identidade PS1 original.

### Bloco 1 — Modos de Jogo Completos, Regras de Partida & Memory Card (`localStorage`)
- [ ] **D1. Menu Pré-Partida / Configuração da Arena (`web/index.html`, `main.js`, `arenaCombat.js`):**
  - Escolher **Modo de Jogo**:
    1. **Arcade — Last Man Standing** *(modo padrão oficial do PS1)*: sem respawn infinito — vence quem sobreviver por último!
    2. **Quest da Facção (`QUEST.BIN` — Arizona / Meteor Crater)**: missão autêntica da facção do carro escolhido (Vigilantes, Coyotes ou Drifters) com briefing oficial do piloto.
    3. **Survival Mode**: ondas crescentes e contínuas de inimigos sem vida extra gratuita, registrando **Ondas / Kills / Recorde**.
    4. **Free-For-All Infinito**: arena livre com respawn contínuo (modo treino/combate livre).
  - Escolher **Número de Inimigos CPU (`1` a `5`)**, respeitando os `8` pontos de spawn (`Placeholder[0..7]`) de `ROUTE66.EXP` (até 6 carros simultâneos como no PS1).
  - Escolher **Rivais** (*Aleatório* ou *Seleção Manual* dentre os 18 carros).
  - Escolher **Dificuldade (`Fácil` / `Normal` / `Difícil`)** ajustando agressividade, precisão, cadência e uso de especiais da IA.
  - Opção **Team / Faction Mode (Vigilantes vs. Coyotes vs. Drifters)**: aliados da mesma facção não atacam nem travam mira no jogador.
- [x] **D2. As 3 Quests Oficiais de Arizona decodificadas de `extracted/QUEST.BIN` (`arenaQuest.js`, `tools/extract_quests.py`):**
  - **Vigilantes** (`#00`–`#05`: Sheila, Torque, Trio, Houston, Convoy, Dave): **A.** Coletar `2 Maletas` (*IDs 10002/10003*) • **B.** *Protect Meteor Observatory* • **C.** *Destroy All Enemies*.
  - **Coyotes** (`#06`–`#11`: Dallas 13, Nina, Molo, Clyde, Obake, Boogie): **A.** Coletar `3 Bombas` (*IDs 10004/10005/10006*) • **B.** *Destroy Gas Stations* (destruir `ServiceStation #1` e `#2`, sem reconstrução durante a missão) • **C.** *Destroy All Enemies*.
  - **Drifters** (`#12`–`#17`: Bob O., Garbage Man, Chase, Chassey, Padre, Dusty): **A.** Coletar `2 Galões de Combustível` (*IDs 10000/10001*) • **B.** *Evade Police* (sem perseguição policial ativa ao concluir) • **C.** *Destroy All Enemies*.
  - Exibe briefing oficial de história dos 15 pilotos principais extraído de `QUEST.BIN` (3 pilotos bônus sem briefing original) + derrota real ao perder o carro ou Observatório.
- [ ] **D3. Tela Pós-Partida (Vitória / Derrota / Placar Final):**
  - Exibir resumo ao terminar *Last Man Standing*, *Quest* ou *Survival*: resultado (`VICTORY!` / `TOTALED!`), Kills, Totaleds, Whammies, Salvage ganho, tempo da partida e botões **Jogar Novamente** / **Garagem**.
- [x] **D4. Memory Card no Navegador (`localStorage` — `vehicleProgress.js`):**
  - Salva permanentemente por veículo (`v8.vehicleProgress.v1`, todos os 18 carros): **Salvage Points**, 4 upgrades (`Speed`, `Accel`, `Armor`, `Avoidance`, limite nível 5), evolução **Hotrod (Lv.2)** conquistada, conclusão e melhor tempo de **Quest** (exibido na garagem; recordes de *Survival* entram com D1).

### ✅ Bloco 2 — Fidelidade Cirúrgica de Itens, Eventos Route 66 & Combate (CONCLUÍDO)
- [x] **D5. Posto de Gasolina Destruído Para de Reparar (`arenaCombat.js`):**
  - Implementado `_isServiceStationDestroyed(st)` vinculando cada baia de reparo (`serviceStations`) ao respectivo `ServiceStation` em `events.destructibles`: quando destruído, o pad verde apaga, some do radar e deixa de curar jogador e IAs.
- [x] **D6. Drop Secreto do `Meteor_Ant` (`oid 0x0121`):**
  - Ao quebrar o meteoro gigante no centro da cratera (`_damageInteractiveProp`), além de liberar a Formiga Gigante, agora dropa a **Chave Inglesa (Wrench)** autêntica definida por `f1 = 0x0041` no `ROUTE66.EXP`.
- [x] **D7. Malhas 3D Reais dos Pickups de Quest & Hover Pod (`ROUTE66.EXP -> XOBF[1]`):**
  - Extraídos e remasterizados (PS1 + 4× HD PBR) em `tools/remaster_combat_assets.py` → `combat_manifest.json` os modelos 3D nativos de **`Hover Pod` (`x1[8]` → `pickup_hover.glb`)**, **`Q_Briefcase` (`x1[20]` → `quest_briefcase.glb`)**, **`Q_GasCan` (`x1[21]` → `quest_gascan.glb`)** e **`Q_Bomb` (`x1[22]` → `quest_bomb.glb`)**, substituindo o clone do Shield e geometrias procedurais.
  - Bots IA agora também buscam, coletam e ativam **Hover Pods** (`hoverTimer`, dobra das rodas `rotation.z`, 4 jatos ciano `hoverRig` e voo elevado sobre obstáculos/cratera).
- [x] **D8. Câmera Olhar para Trás (`C` / Gamepad) + HUD de Combos & Vivos (`index.html`, `style.css`, `main.js`):**
  - Segurar `C` (ou botão R3/Select no controle) inverte instantaneamente a câmera chase para trás sem giro enjoativo + badge `◀ RETROVISOR [C] ▶` (`#rearview-badge`).
  - Barra de combos `#hud-combo-hint` exibe os **3 nomes completos dos combos secretos (`[V] / [B] / [Z]`)** da arma equipada (esmaecendo os que faltam munição) + contador **`VIVOS X/Y`** (`#hud-alive`) no topo da arena.
- [x] **Verificação Bloco 2:** `npm run build` (`✓ built in 14.10s`, `0` erros) e validação ao vivo em `http://127.0.0.1:5173/?veh=0&mode=arena` (`0` erros de console/WebGL/HTTP; HTTP 200 nos 4 novos GLBs; `VIVOS 4/4`, `★ QUEST ON` e `◀ RETROVISOR [C] ▶` verificados).

### Bloco 3 — Identidade PS1 Original na Garagem (Retratos & Vozes dos 18 Pilotos)
- [ ] **D9. Apresentação dos 18 pilotos (parcial):**
  - [x] Extraídos os 55 retratos completos TIM + MDEC, os 54 quadros de rosto, os três painéis de facção e as 18 biografias/especiais oficiais. Primeira pose na garagem/briefing, rostos na lista e progresso salvo.
  - [ ] Integrar poses adicionais, seleção de rivais e tela de vitória. A camada MDEC colorida foi encontrada e extraída na revisão mais recente.
  - Decodificar as poses/retratos oficiais de `SHELL/POSES.TBL` (PS1 + upscale limpo) e exibir na Garagem, seleção de rivais, briefing de Quest e tela de vitória, junto com a **Facção** (Vigilantes / Coyotes / Drifters) e progresso de **Salvage salvo**.
- [x] **D10. Falas XA dos 18 pilotos:** 108 falas extraídas e ligadas a vitória/derrota de Quest, com prévias na garagem. A inspeção do executável identificou essas falas como resultados; não são usadas como narração inventada ao iniciar briefing.
- [x] **D11. Arquivo de cenas originais:** 26 STR convertidos e acessíveis sob demanda na garagem.
- [ ] **D12. Encadeamento de história:** ligar finais à conclusão da campanha completa quando os oito estágios e a progressão estiverem implementados.

---

## Referência técnica — atributos da seleção original

`SLUS_008.68`, tabela RAM `0x80063A80`, registros de 48 bytes. `SHELL.DLL` em offset de arquivo `0x6E9C` executa `lbu a0,44(v0)`; o endereço inclui o índice do atributo. O laço `0x7170..0x7184` percorre quatro bytes. As leituras anteriores como `u16[22]`, `u16[9]` e `u16[23]` eram incorretas.

Os quatro ratings são usados para preservar as diferenças relativas entre veículos na física moderna. Eles não são valores de km/h, aceleração em m/s², nem dano/HP absolutos. O campo de massa em offset 42 continua separado na calibração do remaster.

| ID | Veículo | Velocidade (u8+44) | Aceleração (u8+45) | Blindagem (u8+46) | Esquiva (u8+47) | Durabilidade base / máxima |
|---:|---|---:|---:|---:|---:|---:|
| 00 | Wonderwagon | 174 | 88 | 43 | 155 | 683 / 983 |
| 01 | Thunderbolt | 200 | 172 | 91 | 52 | 903 / 1203 |
| 02 | Dakota Stunt Cycle | 168 | 102 | 25 | 174 | 1200 / 1800 |
| 03 | Samson Tow Truck | 155 | 102 | 128 | 55 | 1069 / 1369 |
| 04 | Livingston Truck | 25 | 74 | 200 | 31 | 1400 / 1700 |
| 05 | Xanadu RV | 57 | 88 | 152 | 71 | 1179 / 1479 |
| 06 | Palomino XIII | 181 | 158 | 116 | 36 | 1014 / 1314 |
| 07 | El Guerrero | 168 | 130 | 103 | 68 | 959 / 1259 |
| 08 | Blue Burro Bus | 64 | 46 | 176 | 56 | 1290 / 1590 |
| 09 | Excelsior Stretch | 135 | 130 | 140 | 37 | 1124 / 1424 |
| 10 | Tsunami | 200 | 200 | 31 | 114 | 628 / 928 |
| 11 | Marathon | 109 | 60 | 37 | 200 | 655 / 955 |
| 12 | Moon Trekker | 161 | 32 | 67 | 154 | 793 / 1093 |
| 13 | Grubb Dual Loader | 90 | 25 | 188 | 39 | 1345 / 1645 |
| 14 | Chrono Stinger | 187 | 165 | 49 | 112 | 710 / 1010 |
| 15 | Vertigo | 194 | 186 | 55 | 93 | 738 / 1038 |
| 16 | Goliath Halftrack | 161 | 60 | 164 | 25 | 1234 / 1534 |
| 17 | Wapiti 4WD | 187 | 116 | 79 | 95 | 848 / 1148 |

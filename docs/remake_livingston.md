# Livingston Truck: nova carroceria 3D

O carro 5 recebeu uma malha nova, modelada por superfícies curvas, peças mecânicas e volumes com bordas arredondadas. Não é subdivisão da malha PS1 nem troca de suas texturas. A direção visual é um caminhão pesado de geração PS3, com identidade dourada/marrom e emblema do touro de chapéu; isso é referência artística, não certificação de paridade com uma produção comercial de PS3.

## Construção

- Capô com seção curva, respiros, travas e painéis laterais volumétricos.
- Cabine com portas, pilares, para-brisa inclinado dividido, molduras e aberturas reais para os vidros. Interior básico com bancos, painel e volante, visível através dos vidros fumês.
- Dormitório com teto arredondado, ventilação e fixações.
- Tanques cilíndricos, degraus com frisos, filtro de ar, escapamentos com curvas e proteção térmica formada por peças em 3D.
- Grade com lâminas independentes, faróis e molduras em 3D, espelhos com hastes e limpadores.
- Chassi, eixos, diferenciais, feixes de suspensão e apoio para semirreboque.
- Pneus arredondados com ressaltos de banda, aros, cubos e porcas modelados. Há seis conjuntos animados e pneus duplos nos conjuntos traseiros. Os pivôs dianteiros foram preservados; os dois eixos traseiros foram deslocados 1,35 m para trás, junto com o alongamento do chassi, plataforma, para-lamas e quinta roda. Comprimento final: 9,85 m.
- Hotrod com teto mais alto, entrada de ar, faróis auxiliares, proteção frontal e acabamento traseiro marrom.
- Sombreamento de contato local calculado offline por raios em BVH e gravado nas cores dos vértices. Rodas são calculadas separadamente para não girar uma sombra fixa de para-lama. Vidros e decalques não obstruem o cálculo.

As superfícies curvas do capô e dos para-lamas têm normais voltadas para fora; os para-lamas usam normais analíticas suaves. Peças muito pequenas mantêm geometria simples para limitar o custo. A cabine continua tendo formas industriais retas onde isso é próprio de um caminhão; esta não é uma recriação escaneada de um veículo real.

## Materiais e arte

Pintura esmaltada, metal, cromo, borracha, vidro fumê, bancos, lentes e luzes de posição têm materiais separados. O vidro usa transparência simples, sem passe de transmissão/refração. As luzes têm emissivo discreto; não foram adicionadas luzes dinâmicas por farol. As fontes raster foram criadas com a ferramenta integrada `image_gen`: um tile de pintura e o emblema reinterpretado a partir do original. Texturas importadas em 512²; o relevo da borracha usa 256².

Fontes em `assets_remastered/custom_models/04_livingston_truck/`: `paint_albedo.png`, `badge.png`, `prompts.json` e `recipe.json`. Os prompts completos e os nomes dos arquivos gerados estão em `prompts.json`.

## Integração e orçamento

Geometria em `web/tools/buildLivingston.mjs`; cálculo de contato em `web/tools/geometryAO.mjs`; exportação em `tools/remake_livingston.py`.

| Variante | Triângulos anteriores | Triângulos novos | Primitivas |
| --- | ---: | ---: | ---: |
| Padrão | 3.736 | 57.500 | 36 |
| Hotrod | 3.860 | 58.432 | 36 |

O exportador deduplica vértices e usa índices, em vez de exportar três vértices independentes por triângulo. As peças estáticas são agrupadas por material; as rodas conservam seus seis pivôs. As imagens embutidas representam aproximadamente 4,33 MiB em RGBA com mipmaps, não uma medição de VRAM. A geometria é mais cara que a anterior e seu custo foi verificado em navegador.

Arquivos HD substituídos: `web/public/assets/vehicles/hd/livingston_truck_stock.glb` e `livingston_truck_upgraded.glb`. O manifesto registra a nova contagem, dimensões, tamanho e fonte da geometria. A garagem informa o novo modelo e a quantidade real de mapas usados.

Foram preservados os GLBs PS1, atributos originais do veículo, dados originais PS1 de armas e os modelos dos outros 17 veículos. Os pontos de montagem **HD** das armas foram ajustados à nova cabine, ao capô e ao chassi, com marcadores correspondentes no GLB. A física HD usa as dimensões novas e o entre-eixos medido de 7,63 m; o modo PS1 continua usando seu próprio envelope.

## Peso e dirigibilidade

A calibração anterior fazia o Livingston acelerar e parar rápido demais. O novo perfil do chassi pesado inclui torque gradual, direção mais lenta, frenagem menos abrupta e menor arrasto ao soltar o acelerador. Torque de marcha reduzida permite sair numa rampa comum sem permitir subir paredões. A marcha à ré tem limite próprio. A IA usa o mesmo perfil e antecipa sua menor capacidade de frenagem.

Na simulação plana a 60 passos/s, sem turbo ou melhorias: 0–60 km/h em 3,27 s e 0–100 em 7,48 s (antes: 0,82 e 2,65 s). A frenagem de 72 km/h leva 2,02 s e 18,33 m (antes: 0,63 s e 5,80 m). Depois de um segundo sem acelerar, preserva 67,58 km/h dos 72 iniciais (antes: 36,43). São resultados do modelo arcade, não medições de um caminhão real ou da arena com tráfego e terreno.

As colisões entre veículos preservam a proporção da massa original, antes comprimida pela normalização da dirigibilidade: Livingston/Dakota = 9:1. Impactos de armas também consideram massa. O casco alongado tem centro deslocado e três sondas ao longo do comprimento para colisões com a arena, sem um círculo excessivamente largo. A suspensão usa os apoios nas posições reais dianteira e traseira; o tandem ainda é agregado em quatro apoios físicos, não seis corpos rígidos independentes.

Para reconstruir: `python tools/remake_livingston.py`, com as dependências Python do projeto, Node e as dependências existentes de `web`. O comando usa os GLBs PS1 públicos para os pivôs e não precisa reler a imagem do disco. `python tools/remaster_vehicles.py --only 4` também reconstrói o novo modelo ao final, quando a receita existe; foi executado para verificar que o pipeline não restaura acidentalmente o modelo antigo. Executar depois `npm run build` em `web`.

## Verificação

- 154 testes JavaScript aprovados, cobrindo geometria indexada, orçamento, seis pivôs, normais do capô, marcadores das armas, sombreamento, aceleração, embalo, frenagem, saída em rampa, marcha à ré, suspensão e colisão da traseira.
- 23 testes Python aprovados.
- Build aprovada e 754 recursos verificados por HTTP.
- Condução e 18 especiais exercitados na arena por 40,03 s, em 1280×720 e qualidade equilibrada: média de 31,3 FPS na Intel HD Graphics 630, percentil 95 de 45,8 ms e pior quadro de 364,1 ms. Nenhum erro de execução registrado. É uma medição local com combate, não uma garantia de 60 FPS ou comparação controlada de desempenho.
- Modelos padrão e Hotrod renderizados em navegador, com comparação sob mesma câmera, luz e sombra. A comparação isolada não reproduz todo o pós-processamento da arena.
- Comparações: `assets_extracted/diagnostics/livingston_comparison_front.png` e `livingston_comparison_rear.png`.
- Preservação e orçamento: `assets_extracted/diagnostics/livingston_remake_validation.json`.

O resultado é um novo modelo funcional inspirado no original, com construção mais detalhada. Não inclui interior completo, cabine animada, danos geométricos localizados ou um semirreboque jogável.

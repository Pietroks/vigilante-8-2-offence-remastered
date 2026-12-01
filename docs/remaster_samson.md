# Samson Tow Truck: texturas e materiais com maior realismo

O pedido de elevar a qualidade em “200%” foi tratado como direção artística, não como uma porcentagem mensurável. Esta etapa vai além da troca de albedo feita nos carros anteriores: revisa também a identidade física dos materiais do Samson, nas variantes padrão e Hotrod. Não equivale a uma nova malha fotorrealista.

## O que mudou

Quatorze substituições de textura preservam o desenho laranja/marfim, faixas, emblemas, lanternas, grades, caçamba e janelas existentes. A pintura foi redesenhada com superfícies mais limpas, detalhes finos e desgaste restrito às bordas, evitando o ruído e as manchas amplificadas da versão automática. As texturas das rodas 01/03 reutilizam os recursos personalizados do Thunderbolt, pois o Samson usa as mesmas entradas da biblioteca nativa; os arquivos dos outros veículos não são alterados.

O processamento anterior estimava metalicidade e relevo pela cor/luminosidade do albedo. Isso podia fazer tinta clara parecer metal e criar relevos falsos nas faixas. Os novos perfis locais atribuem materiais explicitamente:

- Pintura: metalicidade zero, relevo muito discreto e verniz com reflexo mais suave. As faixas impressas não devem parecer chapas amassadas.
- Aço: metalicidade alta e rugosidade média, com relevo apropriado ao piso xadrez e ferragens.
- Cromo: reflexão metálica com relevo controlado, distinguindo regiões de lentes de faróis.
- Borracha: acabamento fosco, sem verniz ou resposta metálica nas faces não texturizadas dos pneus.
- Vidro: tonalidade fumê, metalicidade zero e reflexos moderados. Continua opaco, pois o modelo não possui interior completo; não foi habilitada transmissão/refração com passe extra.
- Faces sem textura: chapa pintada para a carroceria, com acabamento separado para faces que o código original identifica como cromadas.

As máscaras regionais dos mapas físicos são retângulos UV autorados, não segmentação material perfeita de toda a carroceria. Microdetalhes e desgaste são novos detalhes artísticos da remasterização, não informações recuperadas do PS1.

## Fontes e arquivos

Modo de criação: ferramenta integrada `image_gen`, editando texturas existentes. Novas texturas em `assets_remastered/ai_overrides/03_samson_tow_truck/tex_{01,04,06,11,13,24,25,26,27,29,34,36,37,38}.png`.

Na mesma pasta:

- `_wheels/wheel_01.png` e `wheel_03.png`: rodas locais.
- `prompts.json`: prompts completos utilizados.
- `import_metadata.json`: procedência, dimensões e recortes de importação.
- `texture_limits.json`: limites por peça.
- `surface_profiles.json`: identidades materiais, regiões UV e parâmetros de apresentação.

O exportador gera mapas de normal e metalicidade/rugosidade conforme esses perfis e grava metadados opcionais nos materiais HD. `web/src/vehicleSurfaces.js` aplica os ajustes de verniz, reflexo, tintura e intensidade de normal no jogo. Veículos sem esses metadados conservam o comportamento anterior; os GLBs PS1 não recebem os perfis.

Arquivos integrados: `web/public/assets/vehicles/hd/samson_tow_truck_stock.glb` e `samson_tow_truck_upgraded.glb`.

## Custo gráfico

| Variante | Triângulos antes/depois | Primitivas antes/depois | GLB final | Estimativa RGBA + mipmaps |
| --- | ---: | ---: | ---: | ---: |
| Padrão | 2.436 / 2.436 | 32 / 32 | 4,23 MiB | 28,17 MiB |
| Hotrod | 2.500 / 2.500 | 39 / 39 | 3,23 MiB | 19,68 MiB |

As imagens principais usam até 768 px no maior eixo e aproximadamente 512² pixels; peças menores e rodas usam limites menores. O custo de download e memória de texturas aumentou. A estimativa RGBA com mipmaps deriva das dimensões das imagens, não é leitura de VRAM. A revisão usa parâmetros PBR existentes, sem acrescentar samplers, iluminação ou passes de refração; pode alterar as variantes de shader de verniz já existentes.

Não foram adicionados polígonos nem primitivas. Buffers de geometria, atributos físicos, pontos de montagem de armas, todos os GLBs PS1 e os outros 17 veículos foram preservados. Formas angulares, interior ausente e detalhes geométricos simplificados continuam limitando o realismo. Um salto posterior de silhueta e construção exige remodelagem; ampliar ainda mais as texturas não resolve isso.

## Verificação

- 142 testes JavaScript aprovados: inclui preservação dos materiais sem perfil, mapas/cutouts e vidro sem transmissão.
- 23 testes Python aprovados: inclui tinta branca não metálica, relevo discreto, separação de lentes/cromo e perfis somente em HD.
- Build de produção aprovada; 754 recursos verificados no disco e por HTTP, sem erros.
- Comparação 3D em navegador com modelos anteriores e novos, mesma câmera/iluminação e funções de material do jogo, em ambas as variantes. A cena de comparação não reproduz todo o pós-processamento da arena.
- Capturas: `assets_extracted/diagnostics/samson_comparison_front.png` e `samson_comparison_rear.png`.
- Integridade e orçamento: `assets_extracted/diagnostics/samson_remaster_validation.json`.

Reproduzir: `python tools/remaster_vehicles.py --only 3`, com os dados originais extraídos disponíveis; depois `npm run build` dentro de `web`.

Teste final de arena com Samson padrão: 25.0 s, média 32.8 FPS, p95 46.1 ms, maior quadro 200.7 ms, zero erros capturados, Intel HD Graphics 630, Equilibrado com alvo 1280x720. Resolução final 1280x720. É uma amostra de condução/combate, não comparação controlada antes/depois. Relatório e captura: `assets_extracted/diagnostics/browser_benchmark_samson_remastered.json` e `.jpg`.

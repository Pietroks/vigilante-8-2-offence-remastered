# Dakota Stunt Cycle: remasterização de texturas do carro 3

Aplicada às variantes padrão e Hotrod, com o mesmo pipeline de substituições personalizadas usado nos carros 1 e 2. Foram refinados motor, carenagens, superfícies pintadas, tecidos dos uniformes e pintura dos para-lamas com estrelas, emblema F.A.S.T., painéis metálicos, lanterna e rodas. As cores e os motivos das peças existentes foram mantidos como referência. A geometria dos pilotos e da moto continua sendo a do modelo anterior.

## Arquivos e geração

Modo: ferramenta integrada `image_gen`, editando as texturas existentes. Prompts completos em `assets_remastered/ai_overrides/02_dakota_stunt_cycle/prompts.json`; procedência e dimensões em `import_metadata.json` na mesma pasta.

- Onze substituições de texturas do modelo: `tex_{00,03,06,11,12,14,15,16,19,20,23}.png`, em `assets_remastered/ai_overrides/02_dakota_stunt_cycle/`.
- Duas substituições da biblioteca de rodas usadas por este veículo: `_wheels/wheel_00.png` e `_wheels/wheel_01.png` dentro dessa pasta.
- `wheel_01.png` reutiliza a arte já criada para o Thunderbolt, pois a entrada nativa da biblioteca compartilhada é a mesma. Isso não altera o arquivo do carro 2.
- As entradas 03/16 reutilizam a arte do mesmo motivo de nove estrelas; 06/19/20 reutilizam a arte da mesma família de rodas raiadas. As respectivas máscaras alfa nativas são reaplicadas individualmente pelo exportador.
- GLBs integrados: `web/public/assets/vehicles/hd/dakota_stunt_cycle_stock.glb` e `dakota_stunt_cycle_upgraded.glb`.

Uma primeira versão do painel de estrelas foi rejeitada por apresentar tecido em uma peça de para-lama; a revisão final usa pintura esmaltada. A importação ajusta os arquivos gerados ao aspecto UV da referência. O pipeline reaplica alfa nativo e regenera mapas de normal e metalicidade/rugosidade. Detalhes finos de material e desgaste são decisões artísticas novas da remasterização, não informações recuperadas do PS1. Parte das 29 texturas do modelo continua usando o processamento automático anterior; não foi redesenhado o modelo inteiro.

## Orçamento gráfico

O pipeline agora aceita limites por textura em `texture_limits.json` na pasta de substituições de cada veículo. Isso mantém as texturas principais do motor com o orçamento existente (até 768 px no maior eixo e aproximadamente 512² pixels), enquanto tecidos, painéis pequenos e rodas recebem limites mais baixos. Os padrões dos outros carros permanecem iguais quando não há configuração local.

| Variante | Triângulos antes/depois | Primitivas antes/depois | GLB final | Estimativa RGBA + mipmaps |
| --- | ---: | ---: | ---: | ---: |
| Padrão | 2.180 / 2.180 | 22 / 22 | 4,12 MiB | 16,28 MiB |
| Hotrod | 2.100 / 2.100 | 18 / 18 | 2,9 MiB | 11,52 MiB |

Essa estimativa de memória deriva das dimensões das imagens embutidas; não é medição de VRAM. O Wonderwagon padrão tem estimativa de 20,8 MiB pelo mesmo cálculo. O tamanho do download e a memória de texturas aumentam, mas não foram adicionados polígonos nem primitivas ao modelo.

## Verificação

- Buffers de geometria dos dois GLBs idênticos aos anteriores.
- Preservados: os outros 17 veículos, todos os arquivos PS1, atributos físicos e pontos de montagem de armas.
- 20 testes Python aprovados, incluindo limites locais por textura, aspecto/alfa e prioridade de substituições de rodas.
- Build de produção aprovada; 754 recursos verificados por HTTP sem erros.
- Comparação 3D em navegador nas duas variantes, com mesma câmera, iluminação e funções de material do jogo. A cena não reproduz todo o pós-processamento da arena. As URLs dos modelos da comparação incluem revisão para impedir uso de versões anteriores em cache.
- Relatório local: `assets_extracted/diagnostics/dakota_remaster_validation.json`.
- Capturas locais: `assets_extracted/diagnostics/dakota_comparison_front.png` e `dakota_comparison_rear.png`.

Reproduzir exportação: `python tools/remaster_vehicles.py --only 2`, com os arquivos originais extraídos disponíveis. Depois executar `npm run build` dentro de `web`.

Teste final da arena com a Dakota padrão remasterizada: 25.0 s, média 29.4 FPS, p95 49 ms, maior quadro 349.5 ms, zero erros capturados, Intel HD Graphics 630, perfil Equilibrado, alvo 1280x720. A resolução final informada pelo jogo foi 1177x662. É uma amostra de combate e condução, sem comparação controlada antes/depois. Relatório e captura em `assets_extracted/diagnostics/browser_benchmark_dakota_remastered.json` e `.jpg`.

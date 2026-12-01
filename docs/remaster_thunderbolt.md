# Thunderbolt: tratamento de texturas do carro 2

Aplicado às variantes padrão e Hotrod, usando o mesmo pipeline de substituições personalizadas e materiais PBR do Wonderwagon. A nova arte conserva a identidade azul escura/dourada e os desenhos próprios das duas variantes, com mais definição de painéis, frisos, entradas de ar e lanternas. As demais texturas continuam usando os recursos nativos processados; não se trata de uma substituição de todas as 32 texturas do veículo.

## Recursos finais

- Dez texturas de carroceria: `assets_remastered/ai_overrides/01_thunderbolt/tex_{00,05,08,10,15,17,20,23,25,30}.png`.
- Duas texturas próprias de rodas: `assets_remastered/ai_overrides/01_thunderbolt/_wheels/wheel_{01,03}.png`. A biblioteca original deste carro usa índices diferentes dos utilizados no Wonderwagon. Por isso o pipeline agora aceita substituições locais de rodas, com fallback para as compartilhadas; as rodas de outros veículos não são reexportadas nem substituídas.
- GLBs integrados: `web/public/assets/vehicles/hd/thunderbolt_stock.glb` e `thunderbolt_upgraded.glb`, registrados no manifesto existente.
- Prompts completos: `assets_remastered/ai_overrides/01_thunderbolt/prompts.json`.
- Procedência, recortes e dimensões de importação: `assets_remastered/ai_overrides/01_thunderbolt/import_metadata.json`.

Modo de criação: ferramenta integrada `image_gen`, com as texturas existentes como alvos de edição. As saídas foram inspecionadas; uma versão de grade com um farol vertical acrescentado foi rejeitada e corrigida para manter as lâminas horizontais originais. A importação apenas removeu margens de geração das faixas largas e ajustou o tamanho ao aspecto UV original. O exportador reaplica a máscara alfa nativa e gera normal/metallic-roughness. As texturas nativas 00 e 23 são idênticas em pixels, permitindo compartilhar a mesma arte personalizada nessas duas entradas.

O pedido orientou a identidade visual, mas uma geração de textura não é uma recuperação de detalhes originais desconhecidos: microtextura, riscos e desgaste são novos detalhes artísticos da remasterização.

## Orçamento e preservação

| Variante | Triângulos antes/depois | Primitivas antes/depois | GLB final | Estimativa RGBA + mipmaps |
| --- | ---: | ---: | ---: | ---: |
| Padrão | 2.380 / 2.380 | 30 / 30 | 4,37 MiB | 20,69 MiB |
| Hotrod | 2.376 / 2.376 | 32 / 32 | 4,28 MiB | 20,03 MiB |

As rodas locais usam limite de 384 px. A carroceria mantém os limites existentes: até 768 px no maior eixo e aproximadamente 512² pixels por textura. A estimativa RGBA com mipmaps é um orçamento calculado a partir das imagens embutidas, não leitura de VRAM. Como referência, o Wonderwagon padrão tem estimativa de 20,8 MiB pelo mesmo cálculo.

Os buffers de geometria dos dois Thunderbolts são idênticos aos anteriores. Os 17 outros veículos, todos os GLBs PS1, atributos físicos e pontos de montagem de armas foram preservados. A melhoria aumenta tamanho de download e memória de texturas; não aumenta polígonos nem a quantidade de primitivas destes modelos.

Reproduzir exportação: `python tools/remaster_vehicles.py --only 1` (índice interno do carro 2). Fontes originais extraídas continuam necessárias para o pipeline. Após exportar, executar `npm run build` dentro de `web`.

## Validação

- 19 testes Python aprovados, incluindo prioridade de substituições locais, preservação das rodas compartilhadas, limite de resolução e restauração de aspecto/alfa nativos.
- Build de produção aprovada e recursos servidos por HTTP verificados.
- Comparação 3D em navegador usando os GLBs anteriores e novos, com a mesma câmera, iluminação e funções de material do jogo, nas duas variantes. A cena de comparação não reproduz todos os efeitos de pós-processamento e iluminação da arena.
- Relatório de integridade local: `assets_extracted/diagnostics/thunderbolt_remaster_validation.json`.
- Capturas locais: `assets_extracted/diagnostics/thunderbolt_comparison_front.png` e `thunderbolt_comparison_rear.png`.

O resultado é uma remasterização de texturas do modelo existente; geometria original de carroceria, vidros e acabamento das partes ainda não redesenhadas continuam limitando a aparência final.

Teste da arena com o Thunderbolt padrão remasterizado: 25.02 s, média 31.5 FPS, p95 46.8 ms, zero erros capturados, Intel HD Graphics 630, alvo 1280×720. Resolução final 1280x720. É uma amostra de condução/combate, não uma comparação controlada de desempenho antes/depois. Relatório e captura: `assets_extracted/diagnostics/browser_benchmark_thunderbolt_remastered.json` e `.jpg`.

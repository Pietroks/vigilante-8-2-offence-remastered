# Verificação visual dos veículos

> Registro da auditoria anterior à remasterização do Thunderbolt. Depois desta verificação, o carro 2 recebeu texturas personalizadas próprias; ver `remaster_thunderbolt.md`. O carro 3 foi tratado em seguida; ver `remaster_dakota.md`. O carro 4 recebeu a revisão de materiais descrita em `remaster_samson.md`. Os números comparativos abaixo descrevem o estado anterior a essa alteração.

## Comparação do carro 1 com o elenco

O carro 1 é o Wonderwagon (índice interno 0). É o único veículo com sete substituições personalizadas de textura em `assets_remastered/ai_overrides/00_wonderwagon`. Também recebe duas substituições da biblioteca de rodas (`wheel_05.png` e `wheel_06.png`), porque o exportador seleciona essas rodas quando o veículo tem substituições de carroceria. Os outros 17 veículos têm zero substituições personalizadas de carroceria e usam a biblioteca de rodas processada automaticamente.

Todos recebem tratamento HD: aproveitamento das texturas nativas de maior resolução quando disponíveis, ampliação, mapas de normal e de metalicidade/rugosidade, além de melhorias geométricas do exportador. Portanto, existe remasterização nos demais, mas ela não equivale ao trabalho específico feito no Wonderwagon. O número de polígonos varia conforme o veículo; o carro 1 não é o maior modelo do elenco.

Exemplos na variante stock:

| Veículo | Texturas personalizadas de carroceria | Triângulos HD | Arquivo HD |
| --- | ---: | ---: | ---: |
| Wonderwagon | 7 | 3.408 | 5,93 MiB |
| Thunderbolt | 0 | 2.380 | 0,72 MiB |
| Tsunami | 0 | 1.136 | 0,58 MiB |
| Marathon | 0 | 2.232 | 0,82 MiB |

Tamanho do arquivo indica armazenamento, não consumo de VRAM ou qualidade por si só. As texturas personalizadas e sua inspeção visual fundamentam a diferença de tratamento.

## Comparação com os arquivos anteriores

Auditoria executada em 1 de dezembro de 2026 sobre 18 veículos × duas variantes (stock/Hotrod). Os 36 GLBs HD são idênticos aos arquivos do HEAD `c26b54f`.

Comparando com `c26b54f^`, anterior à compressão dos GLBs:

- 2.056 imagens embutidas preservam dimensões e todos os pixels RGBA decodificados, inclusive RGB de pixels transparentes.
- Os 36 modelos preservam os buffers não associados a imagens, incluindo geometria.
- Nós, malhas, accessors, materiais, samplers, animações e associação entre texturas e imagens permanecem iguais nos 36 modelos.

A mudança PNG → WebP e a deduplicação de buffers reduziram o armazenamento sem perda desses dados. Não foi encontrada remoção das texturas personalizadas do Wonderwagon nas versões verificadas. Isso não prova que sua aparência final seja igual sob iluminação ou configurações diferentes.

Reproduzir: `python tools/audit_vehicle_visuals.py`. O comando lê modelos e histórico sem reexportar os recursos do jogo, escreve o relatório em `assets_extracted/diagnostics/vehicle_visual_audit.json` e gera uma comparação de texturas em `assets_extracted/diagnostics/vehicle_texture_comparison.jpg`. A prancha mostra amostras de carroceria do GLB stock, com redução para caber na página; não é uma renderização dos carros nem uma comparação de superfícies equivalentes.

## Diferenças na apresentação

Em relação a `cc38444`, o código de renderização passou a limitar a resolução conforme o preset, desativar GTAO por padrão e usar uma sombra principal de 1024² em vez das duas sombras de 2048². O preset Ultra habilita GTAO e a segunda sombra, mas os mapas atuais continuam configurados em 1024². O perfil Equilibrado atual limita DPR a 1 e pode reduzir a resolução linear até 90% do limite calculado. Antes, o limite global era DPR 2. Em uma tela com DPR 1, reduzir apenas o teto de DPR não muda a resolução inicial; a adaptação ainda pode reduzir a nitidez.

Essas mudanças afetam nitidez, sombras e percepção de profundidade, podendo contribuir para a sensação relatada. Não removem os mapas HD de cor, normal e metalicidade/rugosidade. O carregador continua escolhendo `hd` no modo Remaster em todos os presets. Modo PS1 escolhe outros GLBs e desativa o tratamento físico. A opção de textura nítida usa filtro nearest e também pode deixar o resultado mais pixelado. O sistema de dano escurece a pintura durante o combate; comparar veículos íntegros evita confundir esse efeito com a textura base.

Não foram alterados modelos, texturas ou presets durante esta verificação. Não foi feita uma captura controlada da mesma câmera e iluminação nas versões antiga e atual; portanto a contribuição visual de cada efeito é inferida das configurações verificadas.

## Direção indicada

Preservar o Wonderwagon como referência de acabamento e ampliar a revisão artística às texturas próprias de cada veículo, mantendo cores, desenhos e identidade originais. Ampliar automaticamente a resolução de uma imagem pequena não cria o mesmo detalhe das substituições personalizadas. Ajustar pintura, vidro, pneus e metal por veículo pode melhorar a leitura sem exigir os efeitos mais caros do Ultra. Uma comparação renderizada com câmera, iluminação, estado de dano e resolução fixos é o próximo passo para calibrar a apresentação com segurança.


## Correção de direção do Livingston

A reconstrução autoral do caminhão foi retirada. A versão atual restaura exatamente as duas malhas PS1 e trata suas 35 texturas originais, com fontes nativas de maior resolução, proteção de inscrições/emblemas e materiais por superfície. Detalhes e limites em [restauração do Livingston](remake_livingston.md).

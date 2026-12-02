# El Guerrero — teste de geometria no carro 8

O carro agora combina as 30 texturas já tratadas com uma reconstrução parcial da geometria, aplicada às versões padrão e Hotrod. O desenho, os acessórios e os mapas UV originais continuam como referência. Esta etapa testa melhorias de volume dentro do jogo; não é uma reconstrução completa de toda a lataria em padrão PS3.

## O que mudou

- Quatro vidros reconstruídos a partir dos contornos de cada carroceria, com encaixe, borrachas, frisos e reflexos controlados. Foram removidos os painéis reflexivos antigos dessas regiões.
- Pneus com seção arredondada de 48 segmentos e borracha sem metalicidade; faces dos aros recebem profundidade usando os mesmos sprites e sua orientação UV original.
- Carroceria com dois níveis de subdivisão, maior curvatura nas superfícies adequadas e uma pequena coroa no teto. As chapas da caçamba preservam os planos e as arestas compartilhadas para evitar deformação.
- Painéis dos faróis extrudados com os UVs da própria versão, relevos da grade e frisos assentados sobre a superfície real do piso da caçamba.
- Rodas, eixos e armas conservam os vínculos da montagem original. A correção anterior de apoio dos quatro pneus foi mantida.

## Custo e distância

| Versão | Triângulos próxima | Triângulos distante | GLB |
| --- | ---: | ---: | ---: |
| Padrão | 16.668 | 8.576 | 4,96 MiB |
| Hotrod | 16.964 | 8.620 | 5,21 MiB |

O renderer alterna a carroceria aos 24 m, com histerese de 12%. As rodas continuam no mesmo rig de direção e suspensão; os pontos das armas ficam fora da troca de geometria. Somente um nível da carroceria aparece por vez. A versão HD anterior tinha aproximadamente 2,4–2,5 mil triângulos por carro.

## Texturas preservadas

As 30 texturas possuem fontes nativas de maior resolução. Dez mapas principais receberam refinamento pelo gerador de imagem integrado, com preservação da estrutura das laterais. As rodas usam os sprites locais 01 e 06 com a estrutura nativa preservada. Os mapas principais ficam limitados a 768 pixels no maior eixo e 262.144 pixels por imagem; rodas, 384 pixels.

Prompts e fontes importadas: [07_el_guerrero](../assets_remastered/ai_overrides/07_el_guerrero/).

## Verificação

- 164 testes JavaScript e 30 testes Python passaram.
- Testes conferem apoio dos quatro pneus, ligação dos cubos, transformação dos pontos das armas, limites e UVs dos pneus, borracha não metálica, preservação dos planos e troca de LOD sem duplicar carrocerias.
- Compilação Vite concluída. Permanece o aviso de tamanho do pacote Three.js.
- 754 arquivos públicos conferidos por HTTP, sem erros.
- Comparação frontal e traseira renderizada em WebGL com a mesma câmera, iluminação e resolução. À esquerda está o HD anterior; à direita, a nova geometria. As imagens são capturas do modelo, não imagens promocionais geradas.
- Os atributos e as entradas dos outros 17 veículos permaneceram iguais em relação ao início deste teste. A versão PS1 não recebe a reconstrução.

Diagnósticos, comparação, cópia da versão anterior e relatório do teste de execução: assets_extracted/diagnostics/guerrero/geometry_trial/.

O teste de condução usa uma janela Edge automatizada e isolada, com relógio real. O FPS desse ambiente não constitui comparação controlada com os testes anteriores nem garantia de 60 FPS. O relatório runtime_report.json registra o renderer, a resolução e eventuais erros da execução.

Resultado da build final: 20,4 FPS médios em 25 segundos medidos, alvo 1280x720 com qualidade equilibrada e resolução dinâmica, Intel HD Graphics 630 via ANGLE/Direct3D11; sem erros no relatório e sem exceções capturadas pelo protocolo do navegador. O ensaio anterior do protótipo marcou 25,4 FPS; os ensaios não foram uma comparação controlada.

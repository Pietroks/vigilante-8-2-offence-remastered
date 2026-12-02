# Xanadu RV: restauração visual das duas variantes

O carro 6 mantém as duas malhas PS1, incluindo a carroceria e os acessórios próprios da Hotrod. A melhoria está nas texturas e nos materiais. Não foram inventados para-lamas, para-choques, aberturas, cabine ou componentes. A geração PS3 é uma direção de acabamento; esta restauração não certifica equivalência com a geometria ou o orçamento de um jogo comercial de PS3.

## Fontes e tratamento

As 37 texturas originais passam pelo pipeline. Para 27 delas são usadas correspondências de maior resolução encontradas em `SHARED/COMMON.EXP` e `SHARED/HOTRODS.EXP`; as restantes partem de `SHELL/VEHICLES.EXP`. O redimensionamento busca até 8× a dimensão linear de SHELL, limitado a 512 px nos mapas nativos. Os oito mapas refinados usam até 768 px e 262.144 pixels, conforme sua proporção.

O modo integrado de `image_gen` foi usado para 02, 07, 11, 20, 25, 28, 32 e 33: laterais, fachadas, portas, molduras, faróis, grades e ventilação. Não foi usada CLI/API externa. Os resultados foram conferidos antes de importar, e as margens pretas adicionadas pela geração às faixas horizontais foram recortadas. `import_metadata.json` registra o retângulo e o arquivo de cada resultado.

Nas laterais 02/25 e nos detalhes 32/33, a estrutura da imagem continua vindo da fonte nativa; somente um resíduo fino e limitado de acabamento é transferido, evitando mudar arcos de roda, faixas, o desenho do ventilador e as divisões dos vidros. A inscrição de 02 é preservada diretamente da fonte. Nos mapas 07/11/20/28, foi importada a restauração do desenho completo, respeitando o encaixe UV e a máscara alfa nativa. Os materiais separam pintura creme, borracha, aço, vidro e metal. A pintura recebe relevo discreto, sem transformar detalhes impressos em saliências fortes.

Arquivos finais e prompts completos: `assets_remastered/ai_overrides/05_xanadu_rv/`, com oito PNGs, `prompts.json`, `texture_limits.json`, `surface_profiles.json` e `import_metadata.json`. Os 37 mapas finais e derivados para inspeção são gerados localmente em `assets_remastered/vehicles/05_xanadu_rv/`.

## Integração

`python tools/remaster_vehicles.py --only 5` reconstrói as duas variantes. O modo de preservação nativa evita subdivisão, chassi procedural e redesenho das rodas neste veículo. Posições, normais, cores, UVs e nós correspondem ao PS1. São 277 triângulos na normal e 419 na Hotrod. Pontos das armas e atributos originais foram mantidos.

O arquivo HD de cada variante ocupa aproximadamente 1,8 MiB em disco; isso não é uma medição de VRAM. O volume de imagens é maior que o anterior, mas não foram adicionados novos passes de transmissão/refração ou luzes dinâmicas por veículo.

## Verificação

- 156 testes JavaScript e 25 testes Python aprovados; build aprovada.
- 754 recursos verificados por HTTP, sem erro de referência ou entrega.
- Comparação automatizada de todos os atributos geométricos entre PS1 e HD, inclusive rodas e encaixes das armas.
- Comparação renderizada sob câmera/iluminação iguais, incluindo frente, traseira, laterais e vistas de frente/trás mais diretas.
- Condução automática local por 25,03 s em 1280×720, qualidade equilibrada: nenhum erro de execução, média observada de 17,2 FPS na Intel HD Graphics 630. Não foi feita comparação controlada antes/depois; não é garantia de 60 FPS.
- Relatórios e imagens: `assets_extracted/diagnostics/xanadu/`. O relatório de preservação também registra alterações do Livingston detectadas em paralelo no mesmo workspace; elas não fazem parte desta restauração do Xanadu.

O comando `npm test` também foi ajustado para selecionar `tests/*.test.js`, pois `node --test tests` falhava com a instalação atual de Node no Windows.

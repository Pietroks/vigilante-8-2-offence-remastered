# Palomino XIII: remasterização visual

O carro 7 é originalmente um veículo de levitação: não tem rodas, e sim quatro propulsores. A restauração mantém essa configuração e as diferenças entre normal e Hotrod. O acabamento da geração PS3 serve como referência artística para texturas e materiais; não é uma certificação de equivalência com uma produção comercial de PS3.

## Todas as texturas

As 31 texturas entram no pipeline. Todas têm correspondência nativa de maior resolução em `SHARED/COMMON.EXP` ou `SHARED/HOTRODS.EXP`. Os mapas nativos buscam até 8× a dimensão linear de SHELL, com limite de 512 px. Os mapas refinados respeitam até 768 px e 262.144 pixels; portanto, o fator efetivo depende do tamanho e da proporção de cada fonte.

Doze mapas principais receberam fontes auxiliares da ferramenta integrada `image_gen`: 05, 07, 08, 11, 12, 19, 20, 24, 25, 26, 28 e 29. Não foi usada CLI/API externa. Os arquivos importados ficam em `assets_remastered/ai_overrides/06_palomino_xiii/`, com `prompts.json`, `import_metadata.json`, `texture_limits.json` e `surface_profiles.json`. Os prompts completos, arquivos gerados e recortes de margens estão registrados ali.

As laterais 07/20, a lente 05 e o painel 29 mantêm a estrutura da imagem nativa e recebem apenas detalhe fino e limitado. A marca 13 dos painéis 08/11/29 é recuperada da fonte nativa, com transição suave apenas no fundo ao redor. As máscaras alfa originais são aplicadas pelo importador. As texturas dos efeitos e seus quadros não são substituídos por novos desenhos; a sequência original é preservada. Os 31 albedos e mapas derivados ficam em `assets_remastered/vehicles/06_palomino_xiii/` após reconstrução.

Pintura dourada, vidro e partes mecânicas têm perfis próprios. A pintura usa relevo discreto, sem transformar faixas e inscrições em rugosidade forte. Não foram criadas rodas, para-lamas ou novas peças de carroceria.

## Fixação dos propulsores

A inspeção do GLB mostrou folga entre os bocais dianteiros e as superfícies finais dos seus pods. A fixação agora é calculada depois da suavização PN: uma consulta ao ponto mais próximo da geometria final encontra a superfície original do pod e um pequeno pescoço interno de titânio, de raio 7,5 cm, liga o bocal a ela. As posições dos emissores e da carroceria não são alteradas.

Esses conectores são integrados à malha estática do chassi e ao mesmo material mecânico, sem nós móveis independentes ou novos passes de renderização. O teste geométrico verifica os conectores no arquivo exportado e sua interseção com a superfície dos pods. O plasma é anexado aos quatro emissores existentes em execução. Os sprites antigos desses jatos são substituídos pelo sistema de plasma já existente no modo HD; a cúpula da Hotrod mantém seus cinco quadros originais.

A prévia de comparação usa as mesmas funções de plasma do jogo, congeladas em um instante; a versão `preview_geometry.html` mostra apenas a malha para inspecionar os encaixes. O resultado também é verificado na arena. O veículo inteiro flutuar é o comportamento original de levitação, não um erro de rodas desconectadas.

## Reconstrução e validação

Executar `python tools/remaster_vehicles.py --only 6` e depois `npm run build` em `web`. Os GLBs PS1, atributos e pontos de montagem das armas devem permanecer preservados. A suavização PN e os bocais HD já existentes são mantidos, com a correção das fixações internas dianteiras.

Testes em `web/tests/palominoRemaster.test.js` cobrem a ausência de rodas, os quatro emissores, a fixação dos dois bocais dianteiros à geometria final, o processamento das 31 texturas e os cinco quadros da cúpula. O teste Python de importação confirma que a transição do fundo não altera o centro da marca protegida. Imagens e relatórios locais ficam em `assets_extracted/diagnostics/palomino/`.


Verificação final: 159 testes JavaScript, 26 testes Python e build aprovados. A checagem por HTTP verificou 754 recursos sem erro. Normal: 1.240 triângulos; Hotrod: 1.344. Os outros 17 registros de veículos e seus modelos foram preservados em relação ao início desta etapa. Relatório de preservação: `assets_extracted/diagnostics/palomino/validation.json`.


Condução final da Hotrod na arena: 25,06 s, qualidade equilibrada, alvo de 1280×720, média local de 18,9 FPS na Intel HD Graphics 630 e nenhum erro de execução. Não é comparação controlada de antes/depois e não garante 60 FPS. Relatório: `assets_extracted/diagnostics/palomino/browser.json`. A captura comparativa final está em `assets_extracted/diagnostics/palomino/final_comparison.png`.

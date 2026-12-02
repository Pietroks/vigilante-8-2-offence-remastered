# Livingston: restauração dos recursos originais

A reconstrução autoral foi retirada por alterar o desenho do caminhão. A versão atual preserva exatamente a geometria das duas variantes PS1: cabine, capô, degraus sob a porta, tanques, chassis e rodas. Não adiciona para-lamas traseiros, dormitório na Hotrod, eixos deslocados ou extensão do chassi. O pipeline deixou de chamar o gerador autoral, que foi removido do projeto.

## Texturas

As 35 texturas originais entram na restauração. Para 29 delas, o pipeline encontrou as versões nativas de maior resolução em `SHARED/COMMON.EXP` e `SHARED/HOTRODS.EXP`. As restantes usam a fonte de `SHELL/VEHICLES.EXP`. A ampliação busca até 8× a resolução linear de SHELL, respeitando limite de 512 px para mapas nativos; os oito mapas com fonte auxiliar usam até 768 px e 262.144 pixels. Portanto, o fator final varia conforme o limite de cada imagem.

A ferramenta integrada `image_gen` forneceu detalhe auxiliar para oito texturas: 00, 01, 07, 16, 23, 25, 26 e 27. O resultado gerado não substitui o desenho original: o importador usa a imagem nativa como base e transfere apenas um resíduo fino e limitado de detalhe. Formas amplas, cores e disposição continuam vindo do original. Inscrições e emblemas das texturas 00 e 25 são restaurados diretamente da fonte nativa, pois os resultados gerados alteraram essas áreas. Nenhuma interpretação de lettering gerado é usada como texto original.

Os recortes alfa vêm do original. Não são criados novos recortes de carroceria. Pintura, aço, cromo e vidro usam perfis de materiais diferentes, com relevo reduzido na pintura e nos decalques. As rodas usam suas texturas nativas ampliadas, sem importar o desenho das rodas de outro carro.

Fontes auxiliares, prompts integrais e configuração: `assets_remastered/ai_overrides/04_livingston_truck/` (`prompts.json`, `import_metadata.json`, `texture_limits.json`, `surface_profiles.json` e oito PNGs). Ferramenta: modo integrado, sem CLI/API externa. Todas as 35 imagens finais e seus mapas derivados podem ser inspecionados em `assets_remastered/vehicles/04_livingston_truck/`, gerados localmente pelo pipeline.

## Geometria e integração

O exportador usa `preserve_native_geometry` para este veículo. Isso evita subdivisão, novos componentes e o chassi procedural usado em outros remasters. As variantes HD e PS1 têm os mesmos nós, posições, normais, cores de vértices, UVs e contagem de triângulos. Os materiais e as imagens são aprimorados. Pontos das armas HD voltaram às coordenadas correspondentes PS1.

A calibração de peso, aceleração gradual, embalo, frenagem e massa relativa foi mantida. O apoio das rodas e o envelope da colisão agora seguem as posições e proporções originais, inclusive a diferença entre as variantes. A suspensão continua sendo o modelo arcade de quatro apoios, com tandem traseiro agregado.

Reconstruir com `python tools/remaster_vehicles.py --only 4` e executar `npm run build` em `web`. Os arquivos PS1 e os recursos dos outros veículos são preservados.

## Verificação

153 testes JavaScript, 25 testes Python, build e verificação de 754 recursos HTTP aprovados. O teste local de condução em 720p terminou sem erros de execução; média observada de 26,7 FPS na Intel HD 630. Não é uma comparação controlada com as reconstruções anteriores nem uma garantia de 60 FPS. Relatório local: `assets_extracted/diagnostics/livingston_native_browser.json`.

- Comparação automatizada de todos os atributos geométricos e nós entre os GLBs HD e PS1 das duas variantes.
- Testes de proteção da identidade dos sprites, preservação das formas e limite do detalhe transferido.
- Testes de dirigibilidade pesada, rampas, suspensão, marcha à ré e colisões com dimensões originais.
- Comparações renderizadas com mesma câmera e iluminação: `assets_extracted/diagnostics/livingston_native_front.png`, `livingston_native_rear.png` e `livingston_native_side.png`.

Esta é uma restauração de recursos PS1. As limitações da geometria original permanecem visíveis; não se anuncia paridade gráfica com uma produção de PS3.

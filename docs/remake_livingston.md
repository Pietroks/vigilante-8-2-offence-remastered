# Livingston Truck: remasterização HD completa (padrão Wonderwagon)

A versão atual preserva a silhueta e as proporções autênticas das duas variantes PS1 (Stock e Hotrod), combinando o tratamento completo de texturas PBR com a malha HD subdividida, chassi/3 eixos reforçados e pneus realistas de caminhão:

## Geometria HD, Chassi & 3 Eixos (Sem Rodas Flutuando)

- **Subdivisão curva PN-Triangle com preservação de vincos:** carroceria subdividida (`levels=1`) mantendo cabine, capô, degraus, tanques e escapamentos fiéis ao PS1, sem adicionar peças inventadas ou alongamento artificial.
- **Chassi inferior e 3 eixos pesados (`add_hd_undercarriage_and_axles`):** eixos sólidos dianteiro e tandem traseiro (3 pares `0x8000..0x8005`), dois diferenciais traseiros, longarinas duplas em escada, chapa inferior anti-vazamento de luz, cardan central, bandejas inferiores e amortecedores ligando firmemente cada um dos 6 cubos de roda à base do chassi — eliminando o efeito de rodas flutuando.
- **6 Pneus de Caminhão Arredondados:** subdivisão PN-Triangle (`levels=2`) nos 6 conjuntos de rodas (incluindo os rodados duplos traseiros) + texturas exclusivas de caminhão em `assets_remastered/ai_overrides/04_livingston_truck/_wheels/`:
  - `wheel_09.png` (`384×384`): aro Alcoa 10 furos em alumínio escovado, porcas cromadas, cubo central saliente e lateral de pneu radial comercial em borracha fosca.
  - `wheel_01.png` (`384×384`): face interna em aço escuro grafite com anel de parafusos.
  - `wheel_11.png` (`384×112`): banda de rodagem dupla comercial paralela com sulcos profundos e poeira leve.

## Texturas da Carroceria

As 35 texturas originais entram na remasterização (29 de maior resolução de `SHARED/COMMON.EXP` e `SHARED/HOTRODS.EXP`, com escala até 8× + 8 texturas com detalhe auxiliar em `assets_remastered/ai_overrides/04_livingston_truck/` preservando inscrições/emblemas nativos e perfis PBR por material via `surface_profiles.json`).

## Reconstrução & Integração

Reconstruir com `python tools/remaster_vehicles.py --only 4` e executar `npm run build` em `web`. Os arquivos PS1, pontos de armas e os outros 17 veículos permanecem preservados.

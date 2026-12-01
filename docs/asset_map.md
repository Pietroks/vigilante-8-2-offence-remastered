# Vigilante 8: 2nd Offense (PS1 / `SLUS_008.68`) — Mapa de Assets e Formatos

## 1. Resumo da Imagem do Disco
- **Volume ID:** `V8_SECOND_OFFENSE` (`PLAYSTATION`, Mode 2 / 2352 bytes por setor)
- **Executável principal:** `SLUS_008.68` (`376.832 B`, carga em `0x80010000`, `PC=0x80011540`)
- **Faixas de áudio (CDDA):** `Track 02` a `Track 17` (16 faixas da trilha sonora em PCM 16-bit 44.1 kHz estéreo)
- **Mídia Mode 2 Form 2 (extraída pelo pipeline de mídia, não pelo extrator padrão):** 26 vídeos em `MOVIES/*.STR` + 18 bancos de voz em `SHARED/*.XA`
- **Arquivos de dados extraídos:** 84 arquivos (`19,60 MB`) em `extracted/` via `tools/extract_iso.py`

---

## 2. Mapa de Arquivos Extraídos

| Caminho | Qtd | Conteúdo |
| :--- | ---: | :--- |
| `SLUS_008.68` | 1 | Executável principal MIPS R3000A (`PS-X EXE`) |
| `LEVELS/*.EXP` + `.DLL` | 8 pares | As 8 arenas de *Vigilante 8: 2nd Offense* (`BAYOU`, `HARBOR`, `LAUNCH`, `NUCLEAR`, `OILFIELD`, `OLYMPIC`, `ROUTE66`, `STEELMIL`) |
| `LEVELS/V8/*.EXP` + `.DLL` | 10 pares | **Bônus no disco:** todas as 10 arenas do *Vigilante 8* original (`AIRGRAVE`, `CANYNLND`, `CASNOCTY`, `HOOVRDAM`, `OILFIELD`, `SANDFACT`, `SCRTBASE`, `SKIRESRT`, `VALLYFRM`, `WILDWEST`) |
| `SHARED/HOTRODS.EXP` | 1 | Todos os **18 veículos jogáveis** (`18 × FORM:XOBF`, cada um com malhas `BIN `, animações `ANM ` e sons `SND `) |
| `SHELL/VEHICLES.EXP` | 1 | Veículos da tela de seleção / garagem (`19 × FORM:XOBF`) |
| `SHARED/COMMON.EXP` | 1 | Assets compartilhados de gameplay: armas, explosões, pickups, efeitos (`20 × FORM:XOBF`) |
| `SHARED/*.DLL` | 18 | Overlays de lógica/armas especiais de cada veículo (`BUS`, `CARAVLLE`, `CORSAIR`, `ELGUERRO`, `EXCELSR`, `FRONTIER`, `GRBLDER`, `HALFTRAK`, `LUNAR`, `MARATHON`, `STINGER`, `STNTBIKE`, `TBOLT`, `TOWTRUCK`, `TRUCK`, `TSUNAMI`, `VERTIGO`, `WUNDER`) |
| `SHARED/*.TBL`, `SHELL/*.TBL` | 9 | Tabelas de texturas **PS1 `.TIM` padrão** (header: `u32 count` + `u32 offsets[count+1]`, seguido de blocos `0x00000010` `.TIM`) |
| `SHARED/*.FNT`, `SHELL/SLOGAN.FNT` | 4 | Fontes bitmap do HUD e menus |
| `SHARED/SOUNDS.SND`, `SHELL/*.SND` | 5 | Bancos de efeitos sonoros (ADPCM SPU do PS1) |
| `SHELL/OPTIONS.PSX`, `CURSOR.PSX` | 2 | Objetos 3D de menu no mesmo formato binário de `XOBF BIN ` |
| `QUEST.BIN` | 1 | Dados e objetivos do modo Quest |

---

## 3. Anatomia dos Formatos Luxoflux

### 3.1 Contêiner `.EXP` (IFF `FORM:TERR`)
Todos os 21 arquivos `.EXP` seguem o padrão **IFF** (`4B FourCC` + `u32 Big-Endian size` + payload alinhado a 2 bytes).

Principais chunks dentro de `FORM:TERR`:
- `TITL` / `TEXT` — Título e descrição da arena em ASCII.
- `HEAD` (`26 B`) — Cabeçalho do cenário.
- `SUNA` (`16 B`) — Vetor/parâmetros de iluminação solar.
- `COLS` (`32 B`) — 8 cores RGBA do céu, horizonte, névoa e ambiente.
- `XBMP` — **Imagem `.TIM` padrão de PS1** (texturas do terreno, 8-bit indexado com CLUT).
- `XBGM` — Header de 4 bytes + **imagem `.TIM` padrão de PS1** (panorama / céu de fundo).
- `XTIN` (`9.216 B`) — Metadados/índices de texturas do terreno.
- `ZONE` (`16.384 B` cada, 6 ou 9 por fase) — Zonas do terreno em grade `64×64` × `4 B/célula` (altura + índices/flags de tile).
- `ZMAP` (`2.048 B`) — Mapa de arranjo das `ZONE`s no mundo.
- `JUNC` (`10 B`) e `RSEG` (`26 B`) — Nós e segmentos de estradas.
- `XWAT` — Planos/regiões de água (presente em 7 fases).
- `BSP ` / `BSPI` — Árvore BSP espacial para culling.
- `AIMP` — Malha/mapa de navegação da IA.
- `FORM:XOBF` — Bancos de objetos 3D (`BIN ` + `ANM ` + `SND `).
- `FORM:OBJ ` — Instâncias de objetos posicionados no mapa (prédios, postes, árvores, pickups, spawns) com `HEAD`, `BSPI` e `LGHT`.

### 3.2 Objeto 3D `FORM:XOBF` → Chunk `BIN ` (Little-Endian)

**Exceção das tabelas de imagens:** em `SHELL/POSES.TBL`, cada registro apontado pela tabela de offsets começa com quatro bytes (`u16 width`, `u16 height`) antes do header TIM. Foram decodificados 55 registros de 224×368 lendo o TIM a partir de `offset + 4`. Depois do TIM de cada pose há alinhamento de quatro bytes e um bitstream MDEC v2 com a camada colorida; exportar apenas o TIM produz uma silhueta incompleta. Em `CHARSEL1.TBL`, os registros 0..8 são TIM, mas 9..12 são imagens MDEC precedidas por largura/altura. Não se deve tratar todos os registros `.TBL` como um único tipo.
Verificado em `SHARED/HOTRODS.EXP`:

| Offset | Tipo | Campo |
| :--- | :--- | :--- |
| `0x00` | `u32` | `num_meshes` (quantidade de sub-malhas na Seção 1) |
| `0x04` | `u32` | `meshes_offset` (aponta para tabela `u32 offsets[num_meshes + 1]`) |
| `0x08` | `u32` | `num_colliders` (quantidade de caixas de colisão na Seção 2) |
| `0x0C` | `u32` | `colliders_offset` (tabela de offsets → blocos de `0x20` bytes: tipo + AABB min/max em ponto fixo) |
| `0x10` | `u32` | `num_textures` (quantidade de texturas na Seção 3) |
| `0x14` | `u32` | `textures_offset` (tabela `u32 offsets[num_textures + 1]` de texturas embutidas) |
| `0x18` | `u32` | `num_parts` (quantidade de nós/peças na hierarquia do objeto) |
| `0x1C` | `struct[num_parts]` | Array de peças (`0x1C` = 28 bytes cada; contém posição/vínculo pai-filho/índice de malha) |

---

## 4. Pipeline Recomendado para o Remaster Web (Caminho 1)
1. **Decodificador de Texturas (`.TIM`, `.TBL`, `XBMP`, `XBGM`, `XOBF sec3`) → PNG** (para já inspecionar texturas e prepará-las para upscale HD/PBR).
2. **Decodificador de Veículos 3D (`HOTRODS.EXP` / `VEHICLES.EXP` → `.glTF` / `.GLB`)** com hierarquia de peças (rodas, chassi, armas, partes destrutíveis) e UVs corretos.
3. **Decodificador de Arenas (`LEVELS/*.EXP` → terreno + `FORM:OBJ` + céu + estradas + água → `.glTF` / JSON)**.
4. **Extrator de Áudio** (trilha sonora CDDA `Track 02–17` → OGG/MP3 + SFX `.SND` / vozes `.XA`).
5. **Protótipo Remaster no Navegador (Vite + Three.js / WebGPU)** carregando os veículos e arenas extraídos com iluminação moderna, sombras, texturas HD e física veicular!

## Apresentação nativa extraída — 01/12/2026

`tools/extract_presentation.py` exporta `SHELL/POSES.TBL` para `web/public/assets/presentation/`: 55 PNGs RGBA sem alterações de pixels e um manifesto com três poses para cada um dos 18 pilotos. Cada registro tem quatro bytes de largura/altura antes do TIM comprimido. Esses PNGs `pose_XX.png` são apenas as máscaras, mantidas como fonte auxiliar. A correção atual decodifica o MDEC alinhado logo após cada TIM e exporta os retratos coloridos `portrait_XX.png`; são estes que o manifesto entrega à interface.

A tabela de títulos musicais em `SLUS_008.68` (arquivo `0x541B0`, RAM `0x800639B0`) contém 15 ponteiros. O índice é convertido em faixa CD-DA por +2 na rotina de reprodução do disco do jogo (`0x8001D884`). Os títulos atualizados ficam no manifesto de áudio sem mudar IDs e nomes dos MP3s exportados. Não há título correspondente à faixa 17 nessa tabela.

## Mídia XA/STR e áudio de especiais — 01/12/2026

`python tools/extract_native_media.py` extrai os 18 XA e 26 STR diretamente dos setores brutos do disco e converte para `web/public/assets/media/`. Requer FFmpeg/FFprobe no PATH. Aceita `--voices-only` ou `--videos-only`. Os brutos ficam em `extracted/` e intermediários em `assets_extracted/`, ambos ignorados pelo Git.

O manifesto liga 108 MP3s aos 18 IDs de veículo usando o identificador curto da tabela nativa de pilotos. Cada banco contém canais 0..5 de resultado. Subheaders distinguem arquivo, canal e áudio de padding; não se assume que a ordem dos streams detectados pelo FFmpeg corresponda ao número do canal XA. Os MP4s H.264/AAC preservam a dimensão/FPS dos 26 STR e são carregados individualmente. `preload=none` e ausência de `src` inicial evitam download no carregamento do jogo.

`python tools/audit_specials.py` gera `docs/native_specials_audit.json` e atualiza `special_recipe.fire_samples` no manifesto de áudio. A lista contém chamadas diretas de som do banco do veículo alcançáveis no evento de disparo. As demais chamadas ficam no inventário com fase `other`. Não é uma tradução completa dos especiais ou uma inferência dos seus valores de dano/tempo.

## Camadas de retratos e dados oficiais dos pilotos

Cada registro de POSES.TBL usa a sequência `width:u16, height:u16, TIM, padding até múltiplo de 4, MDEC v2`. O bitstream começa por `u16 tamanho`, `u16 0x3800`, `u16 quantização`, `u16 versão=2`. FFmpeg decodifica a cor com `-f image2 -c:v mdec -video_size WxH`; a saída RGB é combinada à luminância do TIM como alfa. A decodificação anterior somente do TIM não recuperava o personagem completo.

`OPTTABLE.TBL[0..17]` fornece folhas TIM de rostos 32×96 (três quadros por piloto). Os registros 18..35 fornecem idade, especial e biografia, sem necessidade de inventar nomes. `CHARSEL1.TBL[9..11]` contém os painéis MDEC 240×421 das três facções. O extrator registra offsets das camadas e dos textos no manifesto para permitir nova conferência.

`remaster_combat_assets.py --specials-only` recupera os projéteis Wheel O' Fortune de COMMON[1]/HOTRODS[1], roots 3 normal e 2 raro, com PS1/HD separados. A seleção de variante está em TBOLT.DLL 0x548..0x588. Geometria e lançamento foram recuperados; unidades de dano/tempo ainda não estão portadas integralmente.

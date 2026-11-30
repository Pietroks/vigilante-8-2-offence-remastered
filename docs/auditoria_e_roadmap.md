# Auditoria Técnica & Roadmap — Vigilante 8: 2nd Offense Remake

> **Commit base auditado:** `9b1a12b` (`main`) — **Fase A aplicada e verificada**  
> **Fontes originais PS1 comparadas:** `extracted/SLUS_008.68` (USA), `extracted/SHELL/VEHICLES.EXP`, `extracted/LEVELS/ROUTE66.EXP`, `extracted/LEVELS/ROUTE66.DLL`, `extracted/SHARED/*.DLL`  
> **Status do Build & Runtime:** `npm run build` limpo (`0` erros), `0` erros de console/WebGL/HTTP na verificação ao vivo em `http://127.0.0.1:5173/`, `0` nós/assets ausentes.

---

## Resumo do Estado Atual (Já Implementado)

- [x] **18 veículos extraídos + variantes Stock/Hotrod** (36 GLBs PS1 + 36 GLBs HD com PBR e rodas corretas, incluindo as 6 rodas do #13 *Grubb Dual Loader*).
- [x] **Arena Meteor Crater (Route 66) fiel ao `ROUTE66.EXP`** (terreno, estradas, 226 objetos, colisão nativa 3D OBB/Convex, portais de túnel da mina, eventos da fase).
- [x] **Áudio extraído dos binários originais** (VAGs do `SLUS_008.68`, `ROUTE66.DLL` e `SHARED/*.DLL`, CD-DA, motor 4 marchas, efeitos individuais dos 18 veículos).
- [x] **Pilar 3 — Iluminação & Pós-Processamento Next-Gen:** GTAO, Dual-Cascade Sun Shadows (Pseudo-CSM), God Rays volumétricos, Heat Haze, onda de choque refrativa, marcas de pneu/crateras persistentes (`arenaDecals.js`) e ciclo dinâmico de horário (`L`).
- [x] **Pilar 4 — Cenário Vivo & Marcos High-Poly (`arenaLivingWorld.js`):** Observatório com cúpula mecânica, Posto 66 com 6 bombas em reação em cadeia, Donut Shop, 66 Drive-In com feixe volumétrico real da cabine até a tela, vegetação/rochas/tumbleweeds instanciados, faróis IES realistas e luzes policiais.
- [x] **Pilar 5 — Explosões Volumétricas & Física de Partículas (`arenaVfxNextGen.js`):** Bolas de fogo piroclásticas 3D, pool de 6 PointLights com flicker, 700 faíscas com quique físico no solo, 240 brasas térmicas, 180 plumas de fumaça sombreadas pelo sol/fogo, domos de choque Fresnel e estilhaços flamejantes.
- [x] **Fase A — Pacote de Correções Críticas vs PS1 Original (A1–A7)** — *concluída e verificada em navegador + `npm run build`!*
- [x] **Fase B (B1–B5 + B6 OST Completo 16 Faixas CD-DA)** — *concluída e verificada em navegador (`0` erros) + `npm run build`!*
- [x] **Fase C — Pilares Next-Gen Restantes (Pilares 1, 2 e 6)** — *suspensão independente nas 4/6 rodas, dano progressivo + peças voando, kill-cam slow-mo, hit-markers/dano flutuante, presets gráficos e seletor das 16 faixas CD-DA concluídos e verificados!*
- [x] **Otimização de Performance GPU/CPU (Pacote 1)** — *redução de ~40 para ≤6 luzes dinâmicas, sombra única `1024²` otimizada, GTAO opcional (off por padrão), Bloom meia-resolução, `MeshStandardMaterial` nos marcos, Radar 20 Hz e contador de FPS ao vivo!*

---

## ✅ Fase A — Bugs & Divergências Críticas vs PS1 Original (CONCLUÍDA)

### A1. Atributos dos 18 carros lidos nos offsets reais do `SLUS_008.68` + física diferenciada
- [x] Corrigida extração dos atributos em `tools/remaster_vehicles.py` (`struct.unpack_from("<24H", ...)` lendo `u[22]` Top Speed, `u[09]` Accel, `u[21]` Armor/Mass, `u[23]` Avoidance + `hp_stock`/`hp_upgraded`) e atualizado `web/public/assets/vehicles/manifest.json`.
- [x] Criado helper único `getNormalizedVehicleStats(rawStats)` em `web/src/arenaCombat.js` e aplicado em `web/src/main.js` (velocidade de equilíbrio `~73 MPH` no *Grubb* até `~110 MPH` plano / `121+ MPH` com turbo no *Tsunami*; aceleração de arrancada real do *Livingston* até o *Marathon* EV; agilidade de esterço e aderência lateral por *Avoidance*).
- [x] Aplicados `Armor` (`78 HP` *Dakota* → `83 HP` *Tsunami* → `160 HP` *Livingston Truck*), `Mass` (`0.55` → `2.00` com transferência real de impulso e dano recíproco em abalroamentos Jogador↔IA e IA↔IA) e `Avoidance` (resistência a lock-on e curva de mísseis teleguiados) para jogador e bots IA em `web/src/arenaCombat.js`.

### A2. Hardpoints originais de armas restaurados nos 4 veículos faltantes
- [x] Restaurados todos os **8 sockets nativos do `COMMON.EXP` / `HOTRODS.EXP`** (tanto `upgraded` quanto `stock`) para `#02 Dakota Stunt Cycle`, `#10 Tsunami`, `#12 Moon Trekker` e `#16 Goliath Halftrack` no `web/public/assets/vehicles/manifest.json` (`0` veículos faltando).
- [x] Blindado `tools/remaster_vehicles.py` para sempre carregar `manifest.json` existente e preservar o campo `hardpoints` em reconstruções futuras (`--only` ou completas).

### A3. Áudio 3D do projetor do 66 Drive-In (`R66[6]`, `ROUTE66.DLL 0x5018`) restaurado
- [x] Adicionado `theatre_info.booth_pos = [-105.42, -5.88, 57.89]` em `tools/remaster_arena.py` e `web/public/assets/arenas/route66/arena.json`.
- [x] Adicionado fallback automático em `web/src/arenaAudio.js` buscando `kind === "Projectionbooth"` em `destructible_props`, garantindo que o som do projetor sempre toque perto da cabine enquanto ela estiver de pé.

### A4. Plataformas `CraterPlatform` agora são dirigíveis (acesso aos 2 Especiais Verdes)
- [x] Adicionado `"CraterPlatform"` em `CLEAR_COL_ON_DESTROY_NAMES` no `tools/remaster_arena.py` e aplicado `clear_col: true`, `propNode` nas 12 caixas de colisão e `drivableDeck: true` nos 2 pisos de observação (`y = 3.62m`, alinhado exatamente à borda da cratera) em `web/public/assets/arenas/route66/arena.json`.
- [x] Implementado `sampleDrivableDeckHeight(wx, wz, refY, meta, disabledNodes)` e bypass suave da quina do piso em `web/src/arenaCollision.js`, sem afetar a passagem por baixo de outdoors ou do teto do Posto 66.
- [x] Integrado suporte a piso elevado em `sampleArenaHeight(wx, wz, refY)` (`web/src/main.js`), na física dos bots IA (`web/src/arenaCombat.js`) e nos rastos de pneu (`web/src/arenaDecals.js`). Se a `CraterPlatform` for destruída, o deck e suas colisões somem junto.

### A5. Integração dos 18 SFX nativos do PS1 restantes com controle de throttle/mixagem
- [x] Todos os 18 efeitos restantes de `audio_manifest.json` conectados em `web/src/arenaAudio.js`, `web/src/arenaCombat.js` e `web/src/main.js` com `minGapMs` dedicados para enriquecer o áudio sem poluir o mix:
  - **Explosões variadas:** `blast_0`, `blast_1`, `blast_heavy`, `blast_huge` e `fire_blast` (Brimstone/fogo) dentro de `playExplosion()`.
  - **Combate & Estado:** `wreck_sizzle` (ao entrar em *WRECKED*), `metal_hit`, `ricochet_hit` (escudo ativo e tiros em prédios), `hit_confirm` (feedback sutil 2D ao acertar inimigo), `mortar_bounce` (impacto do Sky Hammer) e `whip_crack` (combos secretos).
  - **Colisão & Direção:** `heavy_slam` (colisões fortes `>= 18`), `scrape_0`/`scrape_1` (raspagem lateral em paredes e carros), `tire_burnout` (arrancada com turbo em baixa velocidade) e `debris_bounce` (quique de moedas *Salvage* e destroços de prédios).
  - **Água (futuras arenas):** `water_splash_0`/`water_splash_1` expostos em `playWaterSplash()` prontos para fases aquáticas da Fase B6 (Route 66 é deserto seco).

### A6. Remoção de alocações por frame (GC) e limpeza de código morto
- [x] Substituídos os dois `new THREE.Vector3(...)` por frame da câmera chase em `web/src/main.js` por vetores reutilizáveis (`_chaseTargetPos`, `_chaseTargetLook`).
- [x] Removida a função morta `buildArizonaSkyDome` em `web/src/main.js` e removida a chave legada vazia `"colliders": []` em `tools/remaster_arena.py` e `arena.json`.

### A7. #10 Tsunami — Hover/Ski Pods dianteiros com brilho ciano animado
- [x] Adicionados emissores volumétricos ciano de perfil baixo + halos de colchão de ar sob os pods dianteiros esquerdo/direito (`x = ±1.18..1.24`, `z = 1.66..1.98`, medidos diretamente nos vértices dos GLBs `upgraded` e `stock`) + luz ciano suave em `web/src/main.js` no modo **Remaster HD**, respeitando a roda motriz traseira única (`wheel_rl_12`).

### Verificação Final da Fase A
- **Build de produção (`npm run build`):** `✓ built` com `0` erros.
- **Verificação ao vivo no navegador (`http://127.0.0.1:5173/`, `0` erros de console/WebGL/HTTP):**
  - Garagem `#10 Tsunami`: `Top Speed 100%`, `Accel 98%`, `Armor 23%`, `Avoid 60%`, hover-pods ciano visíveis sem atravessar o chão.
  - Garagem `#02 Dakota Stunt Cycle`: `Armor 18%`, `Avoid 88%` (corrigido!).
  - Garagem `#04 Livingston Truck`: `Armor 100%`, `Accel 18%` (corrigido!).
  - Arena `#10 Tsunami`: `#hud-armor-val = 83`, aceleração com turbo atingindo `121 MPH` em ~2,5s (ativando radar da Highway Patrol).
  - Arena `#04 Livingston Truck`: `#hud-armor-val = 160`.
  - *(Nota: durante a inspeção do screenshot foi detectado e corrigido um bug extra em `arenaCombat.js`: `this.getVehicleManifest?.()` → `this.getManifest?.()`, que fazia o HP do jogador cair no fallback `118` em vez do HP real por carro.)*

---

## 🟡 Fase B — Fidelidade ao PS1 Original (B1–B5 CONCLUÍDOS • B6 Expansão de Disco Pendente)

Recursos autênticos de *Vigilante 8: 2nd Offense* extraídos de `SLUS_008.68`, `ROUTE66.EXP`, `QUEST.BIN` e `SHARED/*.DLL`:

- [x] **B1. Mecânicas únicas para todos os 18 Especiais (`SHARED/*.DLL`):** Reconstruído `executeUniqueSpecial()` + motor de efeitos persistentes (`activeSpecialFX`, `scheduledEvents`, `spawnLightningFX`, `spawnHazardPool`) em `web/src/arenaCombat.js` — agora cada um dos 18 carros possui assinatura própria:
  - `#00 Wonderwagon` (*Tantrum Gun*: rajada cadenciada de 6 foguetes), `#01 Thunderbolt` (*Bass Quake*: pulso sísmico duplo que capota), `#02 Dakota` (*Sidecar Rocket*: arrancada flamejante + 3 foguetes tandem), `#03 Samson` (**Steel Hook**: cabo magnético 3D que puxa e arremessa o rival pelo ar), `#04 Livingston` (*Rolling Thunder*: 3 tiros pesados cadenciados), `#05 Xanadu RV` (**UFO Tractor Beam**: feixe verde volumétrico que levita o rival a +11m e o derruba no chão), `#06 Palomino XIII` (*Super Laser*: feixe perfurante multi-alvo), `#07 El Guerrero` (*Lemming Swarm*: 5 mísseis em arco mergulhando de cima), `#08 Blue Burro Bus` (*Smog Check*: anel incendiário + nuvem tóxica persistente), `#09 Excelsior` (**Lightning Bolt**: raio 3D zigue-zague com salto em cadeia para 2º rival), `#10 Tsunami` (*Riptide Wave*: 3 ondas frontais de knockback), `#11 Marathon` (*Photon Pulse*: 6 pulsos elétricos alternados esquerda/direita), `#12 Moon Trekker` (**Lunar Gravity**: domo Zero-G púrpura que faz rivais flutuarem girando antes de colapsar), `#13 Grubb` (*Scrap Cannon*: chuva de 6 bombas incendiárias), `#14 Chrono Stinger` (**Time Warp**: bolha temporal expansiva de 34m que desacelera rivais e projéteis + boost), `#15 Vertigo` (*Disruptor Ring*: 3 anéis sônicos sequenciais), `#16 Goliath` (*Brimstone Rail*: railgun hipersônico com recuo físico no tanque), `#17 Wapiti` (*Tomahawk Blade*: 2 lâminas de plasma convergentes em curva).
- [x] **B2. Todos os 18 Combos Secretos (3 por arma — `[V]`, `[B]`, `[Z]`):** Expandido `WEAPONS_DB` e `_executeWeaponCombo()` em `web/src/arenaCombat.js` + controles `[V]` / `[B]` / `[Z]` e hint ao vivo em `web/src/main.js` e `web/index.html`:
  - *Bull's Eye:* **Rocket Salvo** (`V`) • **Stampede** (`B`) • **Buckshot** (`Z`)
  - *Interceptor:* **Missile Swarm** (`V`) • **Afterburner** (`B`, propulsão jato + explosão traseira) • **Halo Decoy** (`Z`, flare orbital que desvia mísseis teleguiados inimigos!)
  - *Bruiser:* **Cow Puncher** (`V`) • **Bull's Eye Blast** (`B`, disparo sniper hipersônico) • **Ricochet** (`Z`, projétil que quica 2× no terreno/paredes)
  - *Sky Hammer:* **Turtle Turnover** (`V`) • **Crater Maker** (`B`, cratera sísmica de 22m) • **Air Strike** (`Z`, chuva aérea de 5 morteiros sobre o alvo)
  - *Roadkill:* **Cactus Patch** (`V`) • **Magnetic Mine** (`B`, minas magnéticas que perseguem rivais) • **Bear Hug** (`Z`, mina-armadilha que puxa, desacelera e capota)
  - *Brimstone:* **Fire Wall** (`V`) • **Oil Slick** (`B`, poça de óleo persistente que roda perseguidores) • **Flame Wheel** (`Z`, onda rolante de 7 bolas de fogo)
- [x] **B3. Transformação real dos Hover Pods (`I_Hover` — 18s de voo):**
  - Coletar qualquer um dos 3 `hover` pods de `ROUTE66.EXP` (ou bônus surpresa de Caixa Marrom `?`) ativa `hoverTimer = 18s` em `arenaCombat.js`, com badge ciano `#badge-hover` no HUD (`web/index.html`, `style.css`).
  - Em `web/src/main.js`, as rodas dobram horizontalmente (`rotation.z`) em propulsores Hover com 4 jatos ciano (`hoverPodRig`) + som de propulsor; o carro flutua suavemente sobre o terreno e **segurar `Espaço` sobe até +19m**, permitindo sobrevoar a cratera e alcançar os galões elevados da Mesa Sul!
- [x] **B4. Modo Quest — Meteor Crater + Navegação da IA pelas estradas (`RSEG`/`JUNC`):**
  - Exportados em `tools/remaster_arena.py` e `web/public/assets/arenas/route66/arena.json`: todos os objetos reais de Quest (**4 `Q_GasCan`**, **6 `Q_Bomb`**, **13 `Meteor_small`**) e o grafo conectado das estradas (**89 nós / 85 arestas** gerados dos 25 `RSEG` splines originais).
  - Implementado BFS `_computeRoadWaypoint()` em `web/src/arenaCombat.js` para os bots IA seguirem Route 40 e a borda da cratera quando o alvo está distante (`> 52m`), evitando ficar presos atrás de prédios.
  - Implementado botão `★ QUEST` no topo da arena + cartão de objetivos `#quest-card` (`web/index.html`, `style.css`, `main.js`) com beacons 3D + diamantes pulsantes no radar, chuva periódica de meteoros nos 13 pontos reais `Meteor_small`, proteção do Observatório, eliminação sem respawn infinito dos rivais e cronômetro de conclusão `MM:SS` (`+5000 PTS`).
- [x] **B5. Evolução visual em tempo real via Salvage (Stock Lv.1 → Hotrod Lv.2):**
  - Ao jogar com veículo `Stock (Lv.1)` e coletar **4 moedas amarelas de Salvage**, `onSalvageHotrodEvolve` em `arenaCombat.js` + `main.js` troca o chassi 3D ao vivo para **Hotrod (Lv.2)** com onda de choque dourada, faíscas, som `ui_upgrade_car` e `+15 HP max` sem perder posição, velocidade ou armas!
- [x] **B6 (Parte 1 — Trilha Sonora Completa do Disco Original):** Extraídas e masterizadas **todas as 13 faixas CD-DA restantes (`Track 04..16`)** em `tools/remaster_audio.py` → `web/public/assets/audio/music/` + `audio_manifest.json`, totalizando **todas as 16 faixas oficiais da trilha PS1** selecionáveis ao vivo pelo menu da arena (`#sel-ost-track`) ou botão `⏭`.
- [ ] **B6 (Parte 2 — Expansão Multi-Arenas Futura):**
  - Extração e remasterização das outras **17 arenas** presentes em `extracted/LEVELS/` (7 arenas restantes de V8:2O + 10 arenas clássicas de V8 1998) + falas `.XA` de cutscenes.

### Verificação Final da Fase B (B1–B5 + B6 OST)
- **Build de produção (`npm run build`):** `✓ built` com `0` erros.
- **Verificação ao vivo no navegador (`http://127.0.0.1:5173/?veh=0&mode=arena`):**
  - `0` erros de console/WebGL/HTTP (após corrigir ordem de declaração da variável `pulse` em `drawRadar()`).
  - Modo Quest ativado via `★ QUEST ON`: cartão `#quest-card` visível e atualizando (`0/4` Galões, `0/6` Bombas, `Observatório: PROTEGIDO`, `0/4` Rivais, cronômetro `00:01`+), feixes 3D e diamantes dourados/vermelhos pulsantes no radar, barra `V/B/Z 3 COMBOS` visível no HUD de armas.

---

## ✅ Fase C — Evolução Remake Next-Gen (CONCLUÍDA — Pilares 1, 2 e 6)

- [x] **Pilar 1 — Suspensão Independente nas 4/6 Rodas + Peso Real:**
  - Capturado `wheelSusp` individual por roda (incluindo as 6 rodas do `#13 Grubb Dual Loader` e pivôs dianteiros `steer_*`) em `setupVehicleRig()` (`web/src/main.js`).
  - Simulação mola-amortecedor de chassi (`c.suspY`, `c.suspVel`) escalada pela massa real (`SLUS_008.68` `u16[21]`): compressão realista ao pousar de saltos na cratera, ondulação off-road, inclinação/mergulho de freio proporcional ao peso, extensão (*droop*) das rodas no ar e curso independente por roda acompanhando o terreno/deck sob cada pneu!
- [x] **Pilar 2 — Dano Visual Progressivo & Peças Desprendíveis:**
  - Implementado `_updateChassisDamageVisual()` em `web/src/arenaCombat.js`: lataria escurece/chamusca progressivamente com aumento de aspereza (`roughness`) abaixo de 72% HP e brasa incandescente abaixo de 28% HP / *WRECKED*, restaurando a pintura original ao reparar no Posto 66 ou com Chave Inglesa!
  - Implementado `spawnCarPartBurst()` com geometrias reutilizáveis (capôs, para-choques cromados, portas tortas, calotas) voando girando com física e chamas em golpes pesados (`>= 18` dano), *WRECKED* (3 peças) e *TOTALED* (5–6 peças).
- [x] **Pilar 6 — Polimento de Câmera, HUD & Qualidade de Vida:**
  - **Kill-Cam Slow-Mo opcional no *TOTALED*:** dilatação temporal cinematográfica `0.28×` por `0.68s` + vinheta `#killcam-vignette` (ativável em `#chk-killcam`).
  - **Hit-Markers + Dano Flutuante:** crosshair X `#hit-marker-x` e números `-28` / `WHAMMY!` projetados em tela sobre o alvo atingido (ativável em `#chk-hitmarkers`).
  - **Presets Gráficos (`Alto` / `Médio` / `Desempenho`):** controle ao vivo de DPR, GTAO, sombras e Bloom via `applyQualityPreset()` em `web/src/main.js`.
  - **Seletor Completo das 16 Faixas CD-DA (OST):** dropdown `#sel-ost-track` sincronizado com `arenaAudio.js` (`selectTrackById`) e botão `⏭`.

### Verificação Final da Fase C + 16 Faixas OST
- **Build de produção (`npm run build`):** `✓ built in 6.26s`, `0` erros.
- **Verificação ao vivo (`http://127.0.0.1:5173/?veh=13&mode=arena` — `#13 Grubb Dual Loader` 6 rodas):**
  - `0` erros de console/WebGL/HTTP; todas as `16` faixas CD-DA carregadas em `#sel-ost-track`; `#chk-killcam`, `#chk-hitmarkers` e `#quality-preset-row` ativos; suspensão 6 rodas e dano visual progressivo validados em combate ao vivo (`ARMOR 146`, `SCORE 55`).

---

## ✅ Otimização de Performance GPU/CPU — Pacote 1 (CONCLUÍDO)

- [x] **Corte de ~40 luzes permanentes → máximo 6 luzes reais na cena:**
  - `arenaVfxNextGen.js`: pool de explosões enxugado de `6 → 3` `PointLight`s e orçamento de partículas balanceado (`420` faíscas, `140` brasas, `110` fumaças, `32` estilhaços sem `castShadow`).
  - `arenaEvents.js`: removidas as `9` luzes permanentes das 3 viaturas policiais + `1` luz da Formiga Gigante — viaturas em perseguição próxima usam o pool `nextGenVfx.flashLight()` sob demanda (custo zero de shader quando ociosas).
  - `arenaCombat.js`: removidos `3` `PointLight`s das caixas verdes e `4` `aiHeadLight`s das IAs (substituídos pelos sprites/halos emissivos) e `blastLight.visible = false` no modo HD.
  - `arenaGraphics.js` & `arenaLivingWorld.js` & `main.js`: removidos `hoodFill`, `brakeLight`, `4` luzes de marcos noturnos, `chamberLight`, `2× canopyLight`, `cinemaSpot` e `hoverPodLight` (mantidos os 2 `SpotLight`s reais dos faróis IES do jogador à noite e emissivos/feixes volumétricos nos marcos).
- [x] **Eliminação de 2+ passagens inteiras da cena por frame:**
  - **GTAO desligado por padrão** (`gtaoEnabled: false`, ativado no preset **Ultra** ou manualmente em `#chk-gtao`, e otimizado para `6` samples + `4` PD samples).
  - **Sombras 8× mais leves:** cascata única `1024×1024` (`±88m`, `PCFShadowMap`) no padrão **Alto** (`arenaSunFarLight` desligado fora do **Ultra**), e `castShadow = false` nos **624 arbustos, pedregulhos e cactos** instanciados em `arenaLivingWorld.js`.
- [x] **Fill-rate, Shaders & CPU:**
  - `dpr` padrão travado em `<= 1.25`, `antialias: false` no backbuffer (usado via `EffectComposer`), `UnrealBloomPass` em **meia-resolução (`0.5×`)**.
  - Trocados `9` `MeshPhysicalMaterial` de marcos em `arenaLivingWorld.js` por `MeshStandardMaterial`.
  - Radar 2D (`drawRadar`) reduzido de 60 Hz → **20 Hz** + contador de **FPS ao vivo (`#hud-fps`)** + 4 presets (**Ultra / Alto / Médio / Leve**) no menu da arena.
- [ ] **Pacote 2 (Opcional Futuro — Tamanho de Download & VRAM):** recomprimir texturas PNG 4× dentro dos GLBs HD (`props_hd.glb` 22 MB, `terrain_hd.glb` 14 MB, `roads_hd.glb` 6 MB, carros) para WebP/JPEG otimizado (~75% menores).

---

## Referência Técnica — Tabela Real de Atributos no `SLUS_008.68` (`0x80063A80`)

Valores verificados diretamente no binário `extracted/SLUS_008.68` e agora ativos no `manifest.json`, garagem, física e combate:

| ID | Veículo | Top Speed (`u16[22]`) | Accel (`u16[09]`) | Armor / Mass (`u16[21]`) | HP Base | Avoidance (`u16[23]`) | Hardpoints (`manifest.json`) |
|---:|---|---:|---:|---:|---:|---:|:---:|
| `#00` | Wonderwagon | 22.702 | 28.739 | 6.144 | 98 | 39.723 | OK (8/8) |
| `#01` | Thunderbolt | 44.232 | 37.945 | 10.649 | 121 | 13.403 | OK (8/8) |
| `#02` | Dakota Stunt Cycle | 26.280 | 28.736 | 2.048 | 78 | 44.569 | OK (8/8) *(restaurado)* |
| `#03` | Samson Tow Truck | 26.267 | 11.395 | 12.902 | 132 | 14.208 | OK (8/8) |
| `#04` | Livingston Truck | 18.969 | 5.267 | 18.432 | 160 | 8.136 | OK (8/8) |
| `#05` | Xanadu RV | 22.585 | 8.774 | 14.336 | 140 | 18.328 | OK (8/8) |
| `#06` | Palomino XIII | 40.629 | 14.972 | 12.288 | 129 | 9.332 | OK (8/8) |
| `#07` | El Guerrero | 33.448 | 25.923 | 11.264 | 124 | 17.511 | OK (8/8) |
| `#08` | Blue Burro Bus | 11.840 | 8.784 | 16.384 | 150 | 14.512 | OK (8/8) |
| `#09` | Excelsior Stretch | 33.415 | 18.496 | 13.516 | 135 | 9.612 | OK (8/8) |
| `#10` | Tsunami | 51.400 | 47.715 | 3.072 | 83 | 29.215 | OK (8/8) *(restaurado)* |
| `#11` | Marathon | 15.469 | 48.921 | 4.096 | 88 | 51.237 | OK (8/8) |
| `#12` | Moon Trekker | 8.353 | 14.963 | 9.830 | 117 | 39.491 | OK (8/8) *(restaurado)* |
| `#13` | Grubb Dual Loader | 6.490 | 12.355 | 17.408 | 155 | 10.172 | OK (8/8) |
| `#14` | Chrono Stinger | 42.427 | 47.660 | 7.372 | 105 | 28.721 | OK (8/8) |
| `#15` | Vertigo | 47.810 | 40.499 | 9.216 | 114 | 23.863 | OK (8/8) |
| `#16` | Goliath Halftrack | 15.521 | 12.675 | 15.360 | 145 | 6.564 | OK (8/8) *(restaurado)* |
| `#17` | Wapiti 4WD | 29.883 | 16.752 | 10.240 | 119 | 24.399 | OK (8/8) |

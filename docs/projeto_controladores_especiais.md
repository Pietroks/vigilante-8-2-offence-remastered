# Projeto dos Controladores Nativos — 5 Especiais Restantes

> Documento de engenharia reversa e especificação arquitetural para portar os 5 especiais que ainda estavam em `reconstruction_pending` (`#06`, `#09`, `#15`, `#16`, `#17`) para `web/src/nativeSpecialControllers.js` + `web/src/arenaCombat.js`.
>
> **Evidência verificada em bytes reais do PS1 (`SLUS_008.68`):** todas as instruções e offsets listados abaixo foram checados automaticamente contra os binários em `extracted/SHARED/*.DLL` via `python tools/audit_special_behaviors.py` e gravados em [`docs/native_special_behaviors.json`](native_special_behaviors.json).

---

## 1. Resumo Executivo — O Que a Engenharia Reversa Descobriu

Os 5 `case` antigos em `web/src/arenaCombat.js` eram placeholders inventados antes da leitura dos binários MIPS. O comportamento real no PS1 é radicalmente diferente (especialmente em **Hades Gate** e **Tribal Magic**):

| # | Veículo | Especial (`style` atual) | DLL Nativa (`fire_entry`) | Placeholder Antigo (`arenaCombat.js`) | Comportamento Real Decodificado nos Binários PS1 |
|---:|---|---|---|---|---|
| 06 | Palomino XIII | **Mega Collider** (`laser`) | `CORSAIR.DLL` (`0x738`) | Raio instantâneo 125 m em 1 frame | Feixe articulado de **15 segmentos (`part 1`) + base (`part 3`) + ponta (`part 2`)**: estende 1 seg a cada 2 ticks (30 ticks), sustenta 60 ticks, segura 5 ticks, encolhe transversalmente por 30 ticks (`-129/tick`), **freia o carro disparador em 25%/tick** e empurra + levanta vítimas |
| 09 | Excelsior Stretch | **Chain Lightning** (`lightning`) | `EXCELSR.DLL` (`0x93C`) | 1 raio + 1 pulo instantâneo | **Cadeia elétrica contínua de 180 ticks (3,0 s)**: trava no rival mais próximo elegível (`part 1` + aura `part 3` + flare `part 2`), encadeia em **todos** os rivais sem escudo dentro do raio de salto, causa **-100 inicial + -2 em ~50% dos ticks**, sacode/levita vítimas, solta 5 faíscas a cada 40 ticks e **rompe a cadeia se o alvo primário esticar além do limite** (virando arco solto caótico) |
| 15 | Vertigo | **Star Power** (`disruptor`) | `VERTIGO.DLL` (`0xCE8`) | 3 anéis sônicos radiais no carro | **Satélite orbital persistente (`part 1`)**: orbita Vertigo (Fase 0); ao ativar voa sobre o alvo (Fase 1), projeta mira/retículo no solo por até **95 ticks** ou chegada direta (Fase 2, `part 2/3`), carrega **12 ticks** (Fase 3, `part 4`), dispara **feixe orbital incinerador** (Fases 4/5, `part 5` no solo + queimadura/detritos a cada `5..9` ticks + dano contínuo) e retorna para orbitar Vertigo |
| 16 | Goliath Halftrack | **Hades Gate** (`railgun`) | `HALFTRAK.DLL` (`0x1494`) | Railgun vermelho + recuo | **Portal subterrâneo de teletransporte + terremoto**: 3 orbes orbitantes (`part 2`) = cargas; exige carro no chão + destino dentro da arena; abre **19 anéis ascendentes (`part 1`) a cada 7 ticks** enquanto centraliza Goliath, mergulha para o subsolo (`30` ticks + 3 gêiseres de fogo), **teleporta sob o alvo** (`60` + `30` ticks), **explode portal de fogo (`part 3`, 300 ticks, 12 chamas a cada 3 ticks, arremessa rivais aos céus)**, emerge lançando Goliath (`45` ticks) e dispara **onda sísmica radial no terreno (`257` ticks)** |
| 17 | Wapiti 4WD | **Tribal Magic** (`tomahawk`) | `FRONTIER.DLL` (`0xBC0`) | 2 lâminas homing em curva | **Águia espiritual persistente (`part 1/2`) que mergulha e invoca um TORNADO perseguidor (`part 7`)**: orbita Wapiti (Estado 0); ao ativar caça o alvo por até **450 ticks** (Estado 1), mergulha deixando rastros (`part 3`, Estado 2) e ao tocar o solo **invoca um tornado por 330 ticks** (desacelera `-33/tick`, solta poeira a cada 16 ticks e detritos `part 4/5` em `1/32` ticks, **arremessa vítimas para cima + gira continuamente `+4000/tick` + dano `-30` em `1/32` ticks**, depois encolhe em **30 ticks**) |

> **Nota sobre helpers do executável `SLUS_008.68` confirmados no disassembly:**
> - `0x8003B078(victim, attacker, wepType, dmgDelta, flag)` + `0x80039DCC` / `0x8003A020`: aplicação de dano e verificação de escudo (`half 304(victim)`).
> - `0x80015ADC(playerIdx, val)` / `0x80015AA8(playerIdx, val, r, g, b)` / `0x80015B00(playerIdx, r, g, b)`: buffer de rumble/flash de tela do jogador (`gp + 0xD28 + playerIdx * 8`).
> - `0x8007B874`: contador global de especiais ativos (usado pelos eventos `13` de IA para evitar sobreposição caótica).

---

## 2. Exportação de Modelos Nativos (`tools/remaster_combat_assets.py`)

Todos os índices abaixo foram verificados nos bancos `SHARED/COMMON.EXP` (stock) e `SHARED/HOTRODS.EXP` (upgraded) e correspondem exatamente aos argumentos `a1` passados a `jal 0x0002C17C`:

```python
# Adições ao dicionário native_parts em tools/remaster_combat_assets.py:
6:  [('mega_seg', 1), ('mega_tip', 2), ('mega_emitter', 3)],
9:  [('chain_bolt', 1), ('chain_flare', 2), ('chain_aura', 3)],
15: [('star_sat', 1), ('star_reticle', 2), ('star_lock', 3), ('star_beam', 4), ('star_scorch', 5)],
16: [('hades_ring', 1), ('hades_orb', 2), ('hades_portal', 3)],
17: [('tribal_eagle', 1), ('tribal_glide', 2), ('tribal_trail', 3), ('tribal_debris_a', 4), ('tribal_debris_b', 5), ('tribal_tornado', 7)],
```

- Cada entrada gera `proj_<nome>_{stock,upgraded}.glb` em `assets/combat/ps1/` e `assets/combat/hd/` e registra em `combat_manifest.json`.
- Em testes unitários (sem GLBs carregados) ou fallback de segurança, `api.model(key)` retorna `null` e o controlador deve continuar simulando 100% da física/dano sem depender da malha 3D (mesmo padrão dos controladores já existentes em `nativeSpecialControllers.js`).

---

## 3. Evolução de `web/src/nativeSpecialControllers.js`

### 3.1 Constantes Exportadas

Manter os nomes de `style` já usados por `VEHICLE_SPECIALS` em `arenaCombat.js` para evitar quebrar HUD, IA, saves ou testes:

```js
export const NATIVE_CONTROLLER_STYLES = new Set([
  'riptide', 'lunar', 'scrap', 'timewarp',
  'laser', 'lightning', 'disruptor', 'railgun', 'tomahawk',
]);

export const NATIVE_CONTROLLER_TICKS = Object.freeze({
  // Existentes
  riftDash: 50 + 30 + 15,
  collector: 239,
  hardWarmup: 29,
  hardFlight: 120,
  hardBurst: 90,
  // #06 CORSAIR.DLL — Mega Collider
  colliderSegments: 15,
  colliderStep: 2,          // 0x5C8: 15 * 2 = 30 ticks de extensão
  colliderHold: 60,         // 0x5B8
  colliderPreShrink: 5,     // 0x5D8
  colliderShrink: 30,       // 0x5F0 (-129/tick sobre 4096 em 0x408)
  // #09 EXCELSR.DLL — Chain Lightning
  chainLifetime: 180,       // 0xF60 (3.0 s)
  chainSparkInterval: 40,   // 0x280
  chainWildMin: 5,          // 0x730 (5..14 ticks)
  // #15 VERTIGO.DLL — Star Power
  starLockMax: 95,          // 0x4F8
  starCharge: 12,           // 0x660
  starBeam: 180,            // duração calibrada de reprodução da ANM part 4 (fim via Event 5 em 0xA44)
  // #16 HALFTRAK.DLL — Hades Gate
  hadesRingCount: 19,       // 0xB74 (fases 1..19)
  hadesRingInterval: 7,     // 0xBD0 (133 ticks)
  hadesRingLife: 90,        // 0xBC4
  hadesDive: 30,            // 0xCC4
  hadesUnderground: 60,     // 0xE64
  hadesPreErupt: 30,        // 0xE78
  hadesErupt: 45,           // 0x100C
  hadesEmerge: 45,          // 0x11F8
  hadesHazardLife: 300,     // 0xFE4 (12 chamas a cada 3 ticks em 0x870/0x880)
  hadesRipple: 257,         // 0x2C4
  // #17 FRONTIER.DLL — Tribal Magic
  tribalHuntMax: 450,       // 0xC2C
  tribalTornadoLife: 330,   // 0x9A0
  tribalTornadoShrink: 30,  // 0x454
});
```

### 3.2 Extensão Retrocompatível da Interface `api`

Todos os novos callbacks do objeto `api` devem ser opcionais (`this.api.foo?.(...)`) para manter 100% de compatibilidade com a fixture atual de `web/tests/nativeControllers.test.js`:

| Callback em `api` | Assinatura | Uso |
|---|---|---|
| `placeTransform` | `(mesh, x, y, z, yaw, pitch, roll, sx, sy, sz)` | Escala não-uniforme (encolher X/Y do Mega Collider mantendo Z; alongar segmentos de Chain Lightning entre dois pontos; mergulho da Águia) |
| `setVisible` | `(mesh, visible)` | Ocultar/exibir Goliath no subsolo (`Hades Gate` fases 21–23) e segmentos ainda não revelados do `Mega Collider` |
| `applyImpulse` | `(car, vx, vy, vz, yawRate, pitchRate)` | Levitação/empurrão do Mega Collider, sacudida da Chain Lightning, ejeção vertical do Hades Gate, arremesso + giro do Tornado |
| `isGrounded` | `(car) => boolean` | Validação nativa de lançamento no chão do Hades Gate (`0x14C0`) |
| `arenaBounds` | `() => { minX, maxX, minZ, maxZ }` | Checagem de destino dentro dos limites da arena (`0x14D4..0x1528`) |
| `hasShield` | `(car) => boolean` | Exclusão de alvos protegidos por escudo no Chain Lightning (`0xAC0: lhu 304(s0)`) |
| `fx` | `(kind, payload)` | Disparar VFX leves do `ArenaCombatSystem`: `beamSegment`, `lightningArc`, `sparkBurst`, `fireGeyser`, `shockRing`, `scorchMark`, `terrainRipple`, `screenTint`, `sfx` |

### 3.3 Máquinas de Estado Detalhadas (por Controlador)

#### A. `#06 Mega Collider` (`style === 'laser'`, `tickMegaCollider`)
- **Busy gate:** 1 instância por carro (`this.busy(car)`). Não trava completamente o carro com `this.lock(car)` — em vez disso aplica amortecimento progressivo fiel a `0x44C..0x500`:
  - A cada passo `dt`: `const damp = Math.pow(0.75, dt * 60); car.vx *= damp; car.vz *= damp; car.yawRate *= damp;`
- **Estrutura do estado `s`:**
  - `phase`: `'extending' | 'holding' | 'preShrink' | 'shrinking'`
  - `revealedCount`: `0..15`, `stepAccum`: `0`, `beamLengthPerSeg`: `4.2` m (15 segs ≈ `63` m total — calibrado para a escala da arena)
  - `segments`: array de 15 `{ mesh, hitSet: new Set() }` (respeitando `0x114`: 1 hit por segmento por vítima!), `emitterMesh`, `tipMesh`
  - `crossScale`: `1.0` → decresce `dt * 60 * (129 / 4096)` durante `'shrinking'` (até `0` em ~30 ticks).
- **Transições:**
  1. `extending` (0..30 ticks): a cada `2/60` s incrementa `revealedCount` até 15 e move `tipMesh` para a ponta do último segmento revelado. Ao atingir 15 → `holding`.
  2. `holding` (60 ticks = 1,0 s): todos os 15 segmentos ativos e oscilando brilho/fase (`flipBit ^= 1` a cada tick, como `0x3D4`).
  3. `preShrink` (5 ticks): pausa curta antes do colapso.
  4. `shrinking` (30 ticks = 0,5 s): encolhe `sx = sy = max(0.02, crossScale)` mantendo `sz = 1`, desativa dano novo quando `crossScale < 0.25`. Ao fim → `finish(s)`.
- **Colisão por segmento (fases `extending` e `holding`):**
  - Para cada segmento visível `i`, calcula centro `P_i = origin + forward * ((i + 0.5) * beamLengthPerSeg)` e testa vítimas candidatas em raio `2.8` m (`|dy| < 3.0` m).
  - Se `!seg.hitSet.has(v)`: marca hit, aplica dano calibrado (ex.: `7 * dmgMult` por segmento acertado, somando até ~`55–85` em acerto pleno sem instakill injusto), aplica impulso para frente + elevação vertical (`vy += 6.5` replicando `56(s1) += -10240`) e dispara `fx('sparkBurst', ...)`.
- **Limpeza:** `finish(s)` remove `emitterMesh`, `tipMesh` e os 15 `seg.mesh`.

#### B. `#09 Chain Lightning` (`style === 'lightning'`, `tickChainLightning`)
- **Busy gate:** 1 cadeia ativa por disparador (`this.busy(car)`). Não trava o disparador (Excelsior continua dirigindo!).
- **Seleção de cadeia no `start()` (espelhando `0xA60..0x1284`):**
  - Constantes calibradas de distância: `maxPrimaryRange = 54` m (escala de `0x70000` half-dist), `maxChainHopRange = 36` m (escala de `0xC40000`).
  - Busca o rival vivo mais próximo sem escudo (`!api.hasShield?.(v)`) e que não esteja já eletrocutado por outro Chain Lightning (`!v._electrocutedBy`).
  - Se encontrar alvo primário `<= maxPrimaryRange`:
    - Cria lista encadeada `s.links = [{ fromCar: car, toCar: v0, boltMesh, auraMesh }]`.
    - Loop guloso de encadeamento: a partir do último `toCar`, busca o próximo rival vivo, sem escudo, não incluído em `s.links` e a distância `<= maxChainHopRange`. Adiciona novo link até esgotar alvos no alcance!
    - Para **cada** vítima encadeada no lançamento: marca `v._electrocutedBy = s`, aplica **choque inicial** (`28 * dmgMult`, calibrado a partir do `-100` nativo) e cria `auraMesh = api.model('chain_aura_' + variant)`.
  - Se não houver alvo primário no alcance: inicia em modo **arco solto** (`s.links = []`, `s.wildTimer = 0`).
- **Atualização por tick (`age < 180 / 60 = 3.0s`):**
  - Se `s.links.length > 0`:
    - Checa se o alvo primário morreu ou excedeu `maxPrimaryRange * 1.15`: se sim, **rompe a cadeia inteira** (`snapChain(s)` — limpa `_electrocutedBy`, remove `auraMesh`/bolts secundários e entra em modo arco solto pelo tempo restante, exatamente como `0x578..0x604`!).
    - Se qualquer alvo intermediário morrer ou afastar > `maxChainHopRange * 1.3`, trunca a cadeia a partir dele.
    - Para cada link ativo `(A -> B)`:
      - Atualiza posição/rotação/escala Z do `boltMesh` (ou chama `fx('lightningArc', ...)`).
      - Aplica jitter elétrico em `B` (`applyImpulse`: leve elevação `vy`, tremor lateral aleatório e `roll` jitter).
      - DoT elétrico calibrado a 30 Hz efetivos (equivalente a `rand & 1` com `-2` em 60 Hz): acumulador `s.dotAccum` aplica `1.2 * dmgMult` a cada `1/15` s (~18 DPS por alvo ao longo dos 3 s, totalizando ~80 de dano se ficar preso os 3 s completos!).
    - A cada `40 / 60` s (`0.667 s`): `fx('sparkBurst', { x, y, z, count: 5 })` no alvo primário.
  - Se `s.links.length === 0` (arco solto): a cada `5..14` ticks sorteia novo ponto aleatório à frente do carro (~`16..28` m) e reposiciona o raio visual.
- **Limpeza (`finish(s)`):** remove todos os `boltMesh`, `auraMesh`, `flareMesh` e limpa `v._electrocutedBy` de todas as vítimas (também em morte do dono ou `clear()`).

#### C. `#15 Star Power` (`style === 'disruptor'`, `tickStarPower`)
- **Observação arquitetural:** No PS1, o satélite (`part 1`) existe o tempo todo orbitando Vertigo; na web podemos instanciá-lo sob demanda no `start()` nascendo acima de Vertigo (ou opcionalmente mantê-lo visível como acessório passivo no `ArenaCombatSystem` se quisermos esse toque extra depois), garantindo que `busy(car)` impeça disparo duplo enquanto o satélite não voltar à Fase 0.
- **Estados (`s.phase`):**
  1. `'approach'` (Fase 1): nasce acima de Vertigo (`y + 6.5`), persegue `s.target` (ou ponto `32` m à frente de Vertigo se sem alvo) a `46` m/s, estabilizando altitude em `terrainHeight + 16` m. Ao chegar a `< 22` m (ou após `0.75` s) instancia `reticleMesh` (`star_reticle`) + `lockMesh` (`star_lock`) no solo abaixo do satélite e entra em `'lock'`.
  2. `'lock'` (Fase 2, até `95 / 60 = 1.58 s`): continua rastreando `s.target` XZ com o retículo projetado no solo. Dispara imediatamente se `|dx|, |dz| < 4.5` m OU quando o timer de 95 ticks expirar! Remove `reticleMesh`, instancia `beamMesh` (`star_beam`), entra em `'charge'`.
  3. `'charge'` (Fase 3, `12 / 60 = 0.20 s`): aquece coluna de luz sobre o ponto travado. Ao fim instancia `scorchMesh` (`star_scorch`) no solo e entra em `'beam'`.
  4. `'beam'` (Fases 4/5, `180 / 60 = 3.0 s`):
     - Satélite persegue lentamente o alvo (`14` m/s) arrastando o feixe orbital pelo chão!
     - A cada `5..9` ticks (`0.08..0.15` s): dispara `fx('scorchMark', ...)` + fagulhas/detritos no ponto de impacto do feixe.
     - Colisão contínua: qualquer rival dentro de raio `4.6` m da coluna do feixe recebe dano cadenciado (`~11 * dmgMult` a cada `0.25` s, equivalente ao ritmo probabilístico `rand & 0x1F` + impacto de 32) + impulso de calor para cima.
  5. `'return'` (`0.55` s): remove `beamMesh` e `scorchMesh`, faz o satélite voltar suavemente até Vertigo e chama `finish(s)`.
- **Limpeza:** remove `satMesh`, `reticleMesh`, `lockMesh`, `beamMesh`, `scorchMesh`.

#### D. `#16 Hades Gate` (`style === 'railgun'`, `tickHadesGate`)
- **Pré-condições de ativação (`canActivateSpecial`):**
  - `!this.busy(car)` e `!car.nativeControl`
  - `api.isGrounded?.(car) !== false` (espelhando `0x14C0`: carro precisa estar no chão!)
  - Destino (`target || car`) dentro dos limites da arena (`api.arenaBounds?.()`, espelhando `0x14D4..0x1528`).
- **Trava exclusiva do carro:** `this.lock(car, s, false)` no `start()` — **Goliath fica sob controle exclusivo do controlador durante todo o teletransporte**, imune à física normal e colisões carro-carro (`arenaCombat.js:4311/4361` já respeitam `car.nativeControl`!).
- **Estados (`s.phase`, 100% fiéis aos 6 sub-estados da tabela `0x0020..0x0034`):**
  1. `'opening'` (`19 × 7 = 133` ticks ≈ `2.22` s):
     - A cada `7/60` s gera um anel luminoso (`hades_ring`, vida `90/60` s) que sobe, gira acelerando e encolhe.
     - Centraliza e nivela Goliath suavemente sobre o centro do portal (`x0, z0`).
  2. `'dive'` (`30` ticks = `0.50` s):
     - Afunda Goliath verticalmente dentro do portal (`y` desce `-9` m), dispara `fx('fireGeyser', { count: 3 })` + `fx('screenTint', { r: 255, g: 0, b: 64 })`.
  3. `'underground'` (`60 + 30 = 90` ticks = `1.50` s — combina fases 21 e 22):
     - Oculta visual de Goliath (`api.setVisible?.(visual, false)`), move Goliath para o ponto do alvo (ou `40` m à frente se sem alvo, clampado aos limites da arena). Nos últimos 30 ticks exibe anel de alerta/rumble sob o alvo.
  4. `'erupt'` (`45` ticks = `0.75` s — fase 23):
     - Cria **hazard persistente de erupção** (`s.hazard`, vida `300/60 = 5.0` s, modelo `hades_portal`) no destino! O hazard continua ativo em segundo plano mesmo após Goliath recuperar o controle (usando uma entrada leve independente ou mantendo `s` em fase `'hazardOnly'` sem travar Goliath nem bloquear `busy`? **Melhor:** separar `s.ownerReleased = true` na fase 25 e ajustar `busy(car)` para `this.active.some(s => s.car === car && !s.ownerReleased)`!).
     - Hazard dispara 12 colunas de fogo (1 a cada `3/60` s) e arremessa qualquer rival em raio `6.5` m para cima (`vy = 26`, dano `38 * dmgMult`, 1 hit por alvo a cada `0.8` s).
  5. `'emerge'` (`45` ticks = `0.75` s — fase 24):
     - Reexibe Goliath (`api.setVisible?.(visual, true)`), lança Goliath saindo do portal (`y` sobe de `-4` m até `groundY + 3.5` m com pitch erguido), dispara `fx('terrainRipple', { x, z, duration: 257 / 60 })` (anel sísmico visual + tremor em rivais próximos dentro de `18` m).
  6. `'release'` (fase 25):
     - Chama `this.unlock(car, s)`, aplica impulso residual de saída (`vy = 11`, `vx/vz` para frente), marca `s.ownerReleased = true` (Goliath já pode dirigir e lutar!), e mantém apenas o hazard de chamas até completar seus `300` ticks (então `finish(s)`).
- **Segurança em interrupção (`finish(s)`):** **SEMPRE** chama `api.setVisible?.(visual, true)` antes de `this.unlock(car, s)` para nunca deixar Goliath invisível em caso de morte, troca de veículo ou reset da arena!

#### E. `#17 Tribal Magic` (`style === 'tomahawk'`, `tickTribalMagic`)
- **Busy gate:** 1 águia em caça por disparador (`!this.active.some(s => s.car === car && s.phase !== 'tornado')` — exatamente como `FRONTIER.DLL 0x9C8`: assim que a águia invoca o tornado, o contador global e o estado da águia voltam a `0`!).
- **Estados (`s.phase`):**
  1. `'hunt'` (Estado 1, até `450 / 60 = 7.5` s):
     - Águia (`tribal_eagle`) nasce acima de Wapiti (`y + 5.5`), persegue `s.target` (ou ponto `48` m à frente se sem alvo) a `38` m/s mantendo altitude `target.y + 14` m, inclinando asas nas curvas (`roll`).
     - Quando distância horizontal `< 12` m e alinhada à frente → muda para `'dive'` (pitch negativo acentuado).
     - Se `450` ticks expirarem sem mergulhar → invoca tornado no ponto atual ou encerra com limpeza.
  2. `'dive'` (Estado 2):
     - Mergulha em alta velocidade (`48` m/s) em direção ao solo abaixo do alvo, soltando rastro (`tribal_trail` a cada `2/60` s).
     - Ao atingir `y <= groundY + 1.5`: remove `eagleMesh`, **invoca Tornado (`tribal_tornado`)** no ponto de impacto, libera o busy gate da águia (`s.ownerReleased = true`) e muda para `'tornado'`!
  3. `'tornado'` (`330 / 60 = 5.5` s):
     - Velocidade inicial `28` m/s desacelerando linearmente até `~3.5` m/s ao longo dos 330 ticks (fiel ao `-33/tick` sobre `12207` em `0x13C`).
     - Persegue `s.target` (ou o rival vivo mais próximo se o alvo original morrer), sempre colado em `groundY`.
     - A cada `16/60` s: `fx('dustPuff', ...)`; aleatoriamente (`~2×/s`): detritos giratórios (`tribal_debris_a/b`).
     - **Contato com rivais (raio `4.8` m):** aplica arremesso vertical forte (`vy = Math.max(v.vy, 17)`), spin contínuo (`v.impactYawRate += 6.5 * dt * 60` clampado em `±14`), e dano cadenciado (`10 * dmgMult` a cada `0.45` s, equivalente a `-30` com chance `1/32` por tick!).
  4. `'dissipate'` (`30 / 60 = 0.50` s):
     - Encolhe escala uniforme de `1.0` até `0.0` (fiel ao `-136/tick` sobre `4096` em `0x174`), sem causar dano, e chama `finish(s)`.

---

## 4. Integração em `web/src/arenaCombat.js`

1. **`getNativeControllers()` (`arenaCombat.js:2127`):**
   - Adicionar os novos callbacks opcionais (`placeTransform`, `setVisible`, `applyImpulse`, `isGrounded`, `arenaBounds`, `hasShield`, `fx`) ligando-os aos métodos já existentes (`spawnBeamFX`, `spawnLightningFX`, `spawnExplosion`, `spawnShockRing`, `spawnFlipbook`, `nextGenVfx`, `audio`).
2. **`canActivateSpecial(spInfo, car, target)` (`arenaCombat.js:2160`):**
   - Manter check de `car.nativeControl || this.nativeControllers?.busy(car)`.
   - Adicionar regra específica de `railgun` (**Hades Gate**): exige `car.grounded !== false` e destino dentro de `meta.world` com margem de `18` m.
   - Em `firePlayerWeapon`, atualizar mensagem de feedback caso `railgun` seja bloqueado no ar (`'HADES GATE EXIGE ESTAR NO CHÃO!'`).
3. **`executeUniqueSpecial()` (`arenaCombat.js:2455`):**
   - Como os 5 `style` entram em `NATIVE_CONTROLLER_STYLES`, a linha `if (NATIVE_CONTROLLER_STYLES.has(spInfo.style))` passa a despachá-los automaticamente!
   - Remover os 5 blocos antigos do `switch (spInfo.style)` (`laser`, `lightning`, `disruptor`, `railgun`, `tomahawk`) — sobram apenas `wheel_fortune`, `hook` e `photon` no `switch`.
4. **IA dos Adversários (alinhada aos eventos `13` nativos):**
   - `#06 Mega Collider`: disparar apenas em cone frontal estreito (`|cross| < 0.25 * dot`) e distância `12..65` m.
   - `#09 Chain Lightning`: disparar em curto/médio alcance (`<= 48` m).
   - `#15 Star Power`: disparar a qualquer alcance médio (`15..95` m) quando satélite livre.
   - `#16 Hades Gate` e `#17 Tribal Magic`: preferir emboscada contra alvo lento (`speed < 14` m/s) a média/longa distância (`> 30` m), espelhando exatamente `slti v0, v0, 1525` + `> 0x64000` em `HALFTRAK.DLL:0x17A0` e `FRONTIER.DLL:0xCC0`!

---

## 5. Plano de Implementação em 2 Lotes + Testes

> **Dica de execução:** Com esta especificação pronta e validada contra o MIPS, a implementação dos 2 lotes é direta e determinística (pode inclusive ser executada em um modelo mais econômico como **Neon Medium**).

### Lote 1 — `#06 Mega Collider`, `#09 Chain Lightning` e `#15 Star Power`
1. Exportar os modelos nativos de `6`, `9` e `15` em `tools/remaster_combat_assets.py` e regenerar `combat_manifest.json`.
2. Implementar `tickMegaCollider`, `tickChainLightning` e `tickStarPower` em `web/src/nativeSpecialControllers.js` + callbacks em `arenaCombat.js`.
3. Atualizar `CONTROLLER_PARTIAL` em `tools/audit_special_behaviors.py` para incluir `{6, 9, 15}` e regerar `docs/native_special_behaviors.json`.
4. Adicionar testes em `web/tests/nativeControllers.test.js`:
   - Mega Collider: estende os 15 segmentos em 30 ticks, amortecimento do carro disparador, 1 hit por segmento, encolhimento transversal em 30 ticks e limpeza.
   - Chain Lightning: encadeia em múltiplos rivais próximos, ignora alvo com escudo, rompe cadeia ao esticar além do alcance, limpa `_electrocutedBy` em morte/clear.
   - Star Power: persegue alvo, projeta retículo, dispara feixe após chegada/95 ticks, aplica dano contínuo e limpa todas as malhas.

### Lote 2 — `#16 Hades Gate` e `#17 Tribal Magic`
1. Exportar os modelos nativos de `16` e `17` em `tools/remaster_combat_assets.py` e regenerar `combat_manifest.json`.
2. Implementar `tickHadesGate` (com `ownerReleased` para o hazard de 300 ticks + restauração garantida de visibilidade) e `tickTribalMagic` (águia → mergulho → tornado desacelerante + spin) em `web/src/nativeSpecialControllers.js` + `canActivateSpecial` / IA em `arenaCombat.js`.
3. Atualizar `CONTROLLER_PARTIAL` em `tools/audit_special_behaviors.py` para incluir `{16, 17}` (fechando 18/18 sem nenhum `reconstruction_pending`!) e atualizar `docs/especiais_e_ia.md`.
4. Adicionar testes em `web/tests/nativeControllers.test.js`:
   - Hades Gate: rejeita disparo no ar/fora da arena, trava e oculta Goliath durante subsolo, teleporta ao alvo, libera Goliath enquanto hazard de fogo segue ativo, e **sempre** restaura visibilidade + controle em morte/clear.
   - Tribal Magic: águia caça e mergulha gerando tornado, libera busy gate após spawn do tornado, tornado desacelera + arremessa/gira vítima + encolhe em 30 ticks.
5. Verificação final: `npm test`, `npm run build`, `python -m unittest discover -s tools -p "test_*.py"` e smoke test no navegador ativando os 5 novos especiais sem erros de console/WebGL.

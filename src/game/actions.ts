import { ELEMENT_LABELS, ENEMY_DEFINITIONS, INITIAL_PLAYER } from "./rules";
import type {
  ChoiceEventKind,
  ChoiceEventOption,
  Direction,
  EnemyState,
  EquipmentAbilityKind,
  EquipmentCondition,
  ExpeditionLogEntry,
  ExpeditionState,
  PlayerAction,
  Position,
  Resources,
  SubObjective,
  SubObjectiveKind,
} from "./types";

const BASE_ATTACK_DAMAGE = 6;

export function applyPlayerAction(expedition: ExpeditionState, action: PlayerAction): ExpeditionState {
  if (expedition.status !== "exploring") return expedition;
  if (expedition.pendingEvent) {
    return action.type === "event_choice" ? resolveChoiceEvent(expedition, action.choice) : expedition;
  }
  if (expedition.battle) return applyBattleAction(expedition, action);

  switch (action.type) {
    case "step_forward":
      return step(expedition, vectorFor(expedition.player.facing), "前進した。", true);
    case "step_backward": {
      const vector = vectorFor(expedition.player.facing);
      return step(expedition, { x: -vector.x, y: -vector.y }, "後退した。", true);
    }
    case "turn_left":
      return spendTurn({ ...expedition, returnCharge: 0, player: { ...expedition.player, facing: turnLeft(expedition.player.facing) } }, "左へ向きを変えた。");
    case "turn_right":
      return spendTurn({ ...expedition, returnCharge: 0, player: { ...expedition.player, facing: turnRight(expedition.player.facing) } }, "右へ向きを変えた。");
    case "wait":
      return spendTurn({ ...expedition, returnCharge: 0 }, "その場で待機した。");
    case "inspect":
      return inspectForward({ ...expedition, returnCharge: 0 });
    case "use_item":
      return useItem({ ...expedition, returnCharge: 0 }, action.itemId, false);
    case "return_to_base":
      return returnToBase(expedition);
    default:
      return expedition;
  }
}

function applyBattleAction(expedition: ExpeditionState, action: PlayerAction): ExpeditionState {
  const battle = expedition.battle;
  const enemy = battle ? expedition.enemies.find((candidate) => candidate.id === battle.enemyId) : null;
  if (!battle || !enemy) return { ...expedition, battle: null };

  switch (action.type) {
    case "attack": {
      const weakness = isWeaknessHit(expedition, enemy);
      const damage = attackDamage(expedition, enemy);
      if (damage <= 0) return enemyCounter(expedition, "武器が破損していて攻撃できない。");
      const nextHp = enemy.hp - damage;
      if (nextHp <= 0) {
        const reward = rewardFor(enemy, expedition);
        return spendTurn({
          ...expedition,
          battle: null,
          enemies: expedition.enemies.filter((candidate) => candidate.id !== enemy.id),
          defeatedEnemies: expedition.defeatedEnemies + 1,
          subObjective: advanceSubObjective(expedition.subObjective, "kill_enemies"),
          carried: {
            ...expedition.carried,
            resources: addResources(expedition.carried.resources, reward.resources),
            unidentifiedItems: reward.item ? [...expedition.carried.unidentifiedItems, reward.item] : expedition.carried.unidentifiedItems,
          },
        }, `${ENEMY_DEFINITIONS[enemy.kind].name}を破壊した。${reward.message}`, "reward");
      }
      return enemyCounter(
        updateEnemy({ ...expedition, battle: { ...battle, firstStrikeUsed: true } }, { ...enemy, hp: nextHp }),
        `${ENEMY_DEFINITIONS[enemy.kind].name}に ${damage} ダメージ。${weakness ? "弱点攻撃！" : ""}`
      );
    }
    case "scan": {
      const bonus = scanBonus(expedition);
      const weaponEl = expedition.equipment.weapon.element;
      const grants = bonus >= 1 && weaponEl !== undefined && expedition.equipment.weapon.condition !== "broken";
      const grantMsg = grants ? ` 解析により${ELEMENT_LABELS[weaponEl!]}属性への脆弱性を付与した。` : "";
      return enemyCounter(
        { ...expedition, battle: { ...battle, scanned: true, weaknessGranted: grants } },
        `スキャン完了: ${ENEMY_DEFINITIONS[enemy.kind].name} HP ${enemy.hp}/${enemy.maxHp}。${ENEMY_DEFINITIONS[enemy.kind].hint}${grantMsg}`
      );
    }
    case "flee":
      return Math.random() < 0.72
        ? spendTurn({ ...expedition, battle: null, player: retreatOneTile(expedition) }, "戦闘から距離を取った。")
        : enemyCounter(expedition, "退避に失敗した。");
    case "use_item":
      return useItem(expedition, action.itemId, true);
    default:
      return expedition;
  }
}

function step(expedition: ExpeditionState, delta: Position, message: string, resetReturn: boolean): ExpeditionState {
  const nextPosition = { x: expedition.player.position.x + delta.x, y: expedition.player.position.y + delta.y };
  const nextTile = expedition.map.tiles[nextPosition.y]?.[nextPosition.x];

  if (nextTile?.kind === "door") {
    const newTiles = expedition.map.tiles.map((row, y) =>
      row.map((tile, x) => x === nextPosition.x && y === nextPosition.y ? { ...tile, kind: "floor" as const } : tile)
    );
    return spendTurn(
      updateVisibility({ ...expedition, returnCharge: resetReturn ? 0 : expedition.returnCharge, map: { ...expedition.map, tiles: newTiles } }),
      "隔壁扉を開放した。"
    );
  }

  if (!isWalkable(expedition, nextPosition)) return spendTurn({ ...expedition, returnCharge: 0 }, "隔壁に阻まれて進めない。", "warning");
  const enemy = enemyAt(expedition.enemies, nextPosition);
  if (enemy) {
    const withBattle = { ...expedition, returnCharge: 0, battle: { enemyId: enemy.id, scanned: false, weaknessGranted: false, firstStrikeUsed: false, dodgeUsed: false } };
    return spendTurn(alertNearbyEnemies(withBattle, nextPosition), `${ENEMY_DEFINITIONS[enemy.kind].name}と遭遇した。`, "danger");
  }
  const isFirstDarkEntry = nextTile?.dark === true && nextTile.seen === false;
  const moved = { ...expedition, returnCharge: resetReturn ? 0 : expedition.returnCharge, player: { ...expedition.player, position: nextPosition } };
  return spendTurn(updateVisibility(moved), isFirstDarkEntry ? "暗闇区画に踏み込んだ。視界が著しく制限される。" : message);
}

export function updateVisibility(expedition: ExpeditionState): ExpeditionState {
  const { x: px, y: py } = expedition.player.position;
  const playerInDark = expedition.map.tiles[py]?.[px]?.dark === true;
  const tiles = expedition.map.tiles.map((row, y) =>
    row.map((tile, x) => {
      // Dark tiles are invisible unless the player is also inside a dark zone
      if (tile.dark && !playerInDark) return tile.visible ? { ...tile, visible: false } : tile;
      const inRange = Math.abs(x - px) <= 1 && Math.abs(y - py) <= 1;
      if (inRange) return tile.seen && tile.visible ? tile : { ...tile, seen: true, visible: true };
      return tile.visible ? { ...tile, visible: false } : tile;
    })
  );
  return { ...expedition, map: { ...expedition.map, tiles } };
}

function inspectForward(expedition: ExpeditionState): ExpeditionState {
  const forward = forwardPosition(expedition);
  const object = expedition.objects.find((candidate) => !candidate.used && samePosition(candidate.position, forward));
  if (!object) return spendTurn(expedition, "正面に調査できる対象はない。", "warning");

  if (object.kind === "telepad") {
    return useTelepad(expedition, object.id);
  }

  if (expedition.equipment.tool.condition === "broken") return spendTurn(expedition, "スキャナーが破損していて調査できない。", "warning");

  const scanFailureRate = Math.max(0, (expedition.equipment.tool.condition === "damaged" ? 0.25 : 0) - ability(expedition, "scanner_focus") * 0.05);
  if (scanFailureRate > 0 && Math.random() < scanFailureRate && (ability(expedition, "scan_reroll") <= 0 || Math.random() < 0.35)) {
    return spendTurn(expedition, "損傷したスキャナーがノイズを返した。", "warning");
  }

  const nextObjects = expedition.objects.map((candidate) => candidate.id === object.id ? { ...candidate, used: true } : candidate);
  switch (object.kind) {
    case "container": {
      const scrap = 8 + Math.floor(Math.random() * 8) + ability(expedition, "salvage_bonus");
      const energyCells = Math.random() < 0.25 ? 1 : 0;
      return spendTurn({ ...expedition, objects: nextObjects, subObjective: advanceSubObjective(expedition.subObjective, "open_containers"), carried: { ...expedition.carried, resources: addResources(expedition.carried.resources, { scrap, energyCells }) } }, `補給コンテナを開封。スクラップ ${scrap}${energyCells ? "、エネルギーセル 1" : ""} を回収。`, "reward");
    }
    case "terminal": {
      const logId = `terminal-log-${expedition.turn + 1}`;
      return spendTurn({ ...expedition, objects: nextObjects, subObjective: advanceSubObjective(expedition.subObjective, "inspect_terminals"), carried: { ...expedition.carried, resources: addResources(expedition.carried.resources, { dataCores: 1 }), logs: [...expedition.carried.logs, logId], unidentifiedItems: [...expedition.carried.unidentifiedItems, { id: `encrypted-${expedition.turn + 1}`, type: "encrypted_data", rarityHint: "common", sourceZone: "mid" }] } }, "端末ログを復号。データコア 1 と暗号化データを回収。", "reward");
    }
    case "oxygen_cartridge":
      return spendTurn({ ...expedition, objects: nextObjects, carried: { ...expedition.carried, resources: addResources(expedition.carried.resources, { oxygenCartridges: 1 }) } }, "酸素カートリッジを回収。", "reward");
    case "med_pack":
      return spendTurn({ ...expedition, objects: nextObjects, carried: { ...expedition.carried, resources: addResources(expedition.carried.resources, { medPacks: 1 }) } }, "医療ナノパックを回収。", "reward");
    case "unidentified_item": {
      const itemRarity = expedition.depth >= 2 && Math.random() < 0.2 ? "rare" as const : "uncommon" as const;
      return spendTurn({ ...expedition, objects: nextObjects, carried: { ...expedition.carried, unidentifiedItems: [...expedition.carried.unidentifiedItems, { id: `artifact-${expedition.turn + 1}`, type: Math.random() < 0.35 ? "damaged_blueprint" : "artifact", rarityHint: itemRarity, sourceZone: "deep" }] } }, "未解析アイテムを回収。帰還後に管制室で解析できる。", "reward");
    }
    case "choice_event":
      return spendTurn({ ...expedition, objects: nextObjects, pendingEvent: { objectId: object.id, kind: object.eventKind ?? "salvage_bay" } }, eventIntro(object.eventKind ?? "salvage_bay"), "warning");
    case "mission_terminal":
      return spendTurn({ ...expedition, objects: nextObjects, objectiveComplete: true, carried: { ...expedition.carried, resources: addResources(expedition.carried.resources, { dataCores: 2 }), logs: [...expedition.carried.logs, `mission-core-${expedition.turn + 1}`] } }, "深部管制端末から航路キーを回収した。帰還すれば大きな成果になる。", "reward");
    case "decompression_trap":
      return spendTurn({ ...expedition, objects: nextObjects, pendingEvent: { objectId: object.id, kind: "decompression_trap" } }, eventIntro("decompression_trap"), "warning");
    case "spark_trap":
      return spendTurn({ ...expedition, objects: nextObjects, pendingEvent: { objectId: object.id, kind: "spark_trap" } }, eventIntro("spark_trap"), "warning");
  }
}

function resolveChoiceEvent(expedition: ExpeditionState, choice: ChoiceEventOption): ExpeditionState {
  const event = expedition.pendingEvent;
  if (!event || choice === "leave") return spendTurn({ ...expedition, pendingEvent: null }, "反応を放置して離れた。", "info");
  const careful = choice === "careful";

  if (event.kind === "decompression_trap" || event.kind === "spark_trap") {
    if (careful) {
      const res = event.kind === "decompression_trap" ? { scrap: 15 } : { energyCells: 1 };
      const msg = event.kind === "decompression_trap" ? "慎重に密封。スクラップ 15 を回収。" : "慎重に処理。エネルギーセル 1 を回収。";
      return spendTurn({ ...expedition, pendingEvent: null, carried: { ...expedition.carried, resources: addResources(expedition.carried.resources, res) } }, `${eventName(event.kind)}を${msg}`, "reward");
    }
    const success = Math.random() < 0.55 + scanBonus(expedition) * 0.05;
    if (event.kind === "decompression_trap") {
      const res = success ? { scrap: 25 } : { scrap: 10 };
      const failPenalty = success ? expedition : { ...expedition, player: { ...expedition.player, oxygen: Math.max(0, expedition.player.oxygen - 15), oxygenLeakTurns: expedition.player.oxygenLeakTurns + 3 }, equipment: degradeEquipment(expedition.equipment, "armor") };
      const msg = success ? "強行突破。スクラップ 25 を回収。" : "突破に失敗。酸素 -15、酸素漏れ、防具損傷。スクラップ 10 を回収。";
      return spendTurn({ ...failPenalty, pendingEvent: null, carried: { ...failPenalty.carried, resources: addResources(failPenalty.carried.resources, res) } }, `${eventName(event.kind)}を${msg}`, success ? "reward" : "danger");
    }
    const res = success ? { energyCells: 2, scrap: 10 } : { energyCells: 1 };
    const failPenalty = success ? expedition : { ...expedition, player: { ...expedition.player, hp: Math.max(0, expedition.player.hp - 6) }, equipment: degradeEquipment(expedition.equipment, "tool") };
    const msg = success ? "強行処理成功。エネルギーセル 2、スクラップ 10 を回収。" : "処理に失敗。HP -6、ツール損傷。エネルギーセル 1 を回収。";
    return spendTurn({ ...failPenalty, pendingEvent: null, carried: { ...failPenalty.carried, resources: addResources(failPenalty.carried.resources, res) } }, `${eventName(event.kind)}を${msg}`, success ? "reward" : "danger");
  }

  const success = Math.random() < (careful ? 0.82 : 0.58 + scanBonus(expedition) * 0.05);
  const damage = success ? 0 : careful ? 2 : 6;
  const oxygenCost = careful ? 4 : 1;
  const reward = eventReward(event.kind, careful, success);
  return spendTurn({ ...expedition, pendingEvent: null, player: { ...expedition.player, hp: Math.max(0, expedition.player.hp - damage), oxygen: Math.max(0, expedition.player.oxygen - oxygenCost) }, carried: { ...expedition.carried, resources: addResources(expedition.carried.resources, reward.resources), unidentifiedItems: reward.item ? [...expedition.carried.unidentifiedItems, reward.item] : expedition.carried.unidentifiedItems } }, `${eventName(event.kind)}を${careful ? "慎重に処理" : "強行処理"}した。${reward.message}${damage ? ` HP -${damage}` : ""}`, success ? "reward" : "danger");
}

function returnToBase(expedition: ExpeditionState): ExpeditionState {
  if (!samePosition(expedition.player.position, expedition.map.returnPosition)) return spendTurn({ ...expedition, returnCharge: 0 }, "帰還ビーコンの有効範囲外だ。", "warning");
  if (hasAdjacentEnemy(expedition)) return spendTurn({ ...expedition, returnCharge: 0 }, "敵性反応が近すぎる。帰還シーケンスが中断された。", "danger");
  const nextCharge = expedition.returnCharge + 1;
  if (nextCharge >= expedition.returnChargeRequired) {
    const sub = expedition.subObjective;
    const subCarried = sub?.complete ? { ...expedition.carried, resources: addResources(expedition.carried.resources, sub.reward) } : expedition.carried;
    const subMsg = sub?.complete ? ` サブ目標達成。${sub.rewardLabel}を獲得。` : "";
    return { ...expedition, status: "returned", returnCharge: nextCharge, carried: subCarried, log: [logEntry(expedition.turn, `帰還ビーコンが同期し、拠点へ帰投した。${subMsg}`, "reward"), ...expedition.log].slice(0, 8) };
  }
  return spendTurn({ ...expedition, returnCharge: nextCharge }, `帰還ビーコン同期中 ${nextCharge}/${expedition.returnChargeRequired}。`, "warning");
}

function spendTurn(expedition: ExpeditionState, message: string, tone: ExpeditionLogEntry["tone"] = "info"): ExpeditionState {
  const nextTurn = expedition.turn + 1;
  const oxygenCost = Math.max(0, INITIAL_PLAYER.oxygenPerAction - ability(expedition, "oxygen_saver"));
  const oxygenAfterAction = Math.max(0, expedition.player.oxygen - oxygenCost);
  const leakDamage = expedition.player.oxygenLeakTurns > 0 ? 2 : 0;
  const oxygen = Math.max(0, oxygenAfterAction - leakDamage);
  const oxygenDamage = oxygen === 0 ? INITIAL_PLAYER.oxygenDepletedDamage : 0;
  const hp = Math.max(0, expedition.player.hp - oxygenDamage);
  const oxygenLeakTurns = Math.max(0, expedition.player.oxygenLeakTurns - 1);
  const status = hp <= 0 ? "failed" : expedition.status;
  const entries: ExpeditionLogEntry[] = [logEntry(nextTurn, message, tone)];
  if (leakDamage > 0) entries.push(logEntry(nextTurn, "酸素漏れが続いている。酸素 -2。", "warning"));
  if (oxygenDamage > 0) entries.push(logEntry(nextTurn, "酸素切れで生命維持が低下。HP -2。", "danger"));
  if (oxygen <= 10 && oxygen > 0) entries.push(logEntry(nextTurn, "酸素残量が危険域。帰還判断が必要だ。", "danger"));
  else if (oxygen <= 30 && oxygen > 10) entries.push(logEntry(nextTurn, "酸素残量が30を下回った。", "warning"));
  if (hp <= 10 && hp > 0) entries.push(logEntry(nextTurn, "HPが危険域。", "danger"));
  if (status === "failed") entries.push(logEntry(nextTurn, "探索班の生命反応が途絶した。", "danger"));
  const next: ExpeditionState = { ...expedition, status, turn: nextTurn, player: { ...expedition.player, oxygen, hp, oxygenLeakTurns }, log: [...entries, ...expedition.log].slice(0, 8) };
  return next.status === "exploring" && !next.battle && !next.pendingEvent ? moveEnemies(next) : next;
}

function enemyCounter(expedition: ExpeditionState, message: string): ExpeditionState {
  const enemy = expedition.battle ? expedition.enemies.find((candidate) => candidate.id === expedition.battle?.enemyId) : null;
  if (!enemy) return spendTurn(expedition, message);
  const battle = expedition.battle!;
  if (!battle.dodgeUsed && ability(expedition, "dodge_module") > 0) {
    return spendTurn(
      { ...expedition, battle: { ...battle, dodgeUsed: true } },
      `${message} 回避モジュールが作動—被弾を無効化した。`,
      "info"
    );
  }
  const depthBonus = expedition.depth === 3 ? 4 : expedition.depth === 2 ? 2 : 0;
  const damage = Math.max(1, ENEMY_DEFINITIONS[enemy.kind].damage + depthBonus - armorReduction(expedition));
  const leak = enemy.kind === "mutant_creature" && Math.random() < 0.18 ? 2 : 0;
  const next = spendTurn({ ...expedition, player: { ...expedition.player, hp: Math.max(0, expedition.player.hp - damage), oxygenLeakTurns: expedition.player.oxygenLeakTurns + leak }, equipment: Math.random() < 0.12 ? degradeEquipment(expedition.equipment, "armor") : expedition.equipment }, `${message} 反撃を受けた。HP -${damage}${leak ? "、酸素漏れ" : ""}`, "danger");
  return next.player.hp <= 0 ? { ...next, status: "failed" } : next;
}

function useItem(expedition: ExpeditionState, itemId: "med_pack" | "oxygen_cartridge", inBattle: boolean): ExpeditionState {
  if (itemId === "med_pack") {
    if (expedition.carried.resources.medPacks <= 0) return inBattle ? enemyCounter(expedition, "医療ナノパックがない。") : spendTurn(expedition, "医療ナノパックがない。", "warning");
    const next = { ...expedition, player: { ...expedition.player, hp: Math.min(expedition.player.maxHp, expedition.player.hp + INITIAL_PLAYER.medPackHeal + ability(expedition, "med_efficiency")) }, carried: { ...expedition.carried, resources: addResources(expedition.carried.resources, { medPacks: -1 }) } };
    return inBattle ? enemyCounter(next, "医療ナノパックを使用した。") : spendTurn(next, "医療ナノパックを使用した。", "info");
  }
  if (expedition.carried.resources.oxygenCartridges <= 0) return inBattle ? enemyCounter(expedition, "酸素カートリッジがない。") : spendTurn(expedition, "酸素カートリッジがない。", "warning");
  const next = { ...expedition, player: { ...expedition.player, oxygen: Math.min(expedition.player.maxOxygen, expedition.player.oxygen + INITIAL_PLAYER.oxygenCartridgeRestore + ability(expedition, "oxygen_saver") * 5) }, carried: { ...expedition.carried, resources: addResources(expedition.carried.resources, { oxygenCartridges: -1 }) } };
  return inBattle ? enemyCounter(next, "酸素カートリッジを使用した。") : spendTurn(next, "酸素カートリッジを使用した。", "info");
}

function updateEnemy(expedition: ExpeditionState, enemy: EnemyState): ExpeditionState {
  return { ...expedition, enemies: expedition.enemies.map((candidate) => candidate.id === enemy.id ? enemy : candidate) };
}

function attackDamage(expedition: ExpeditionState, enemy?: EnemyState): number {
  const base = expedition.equipment.weapon.stats.attack ?? BASE_ATTACK_DAMAGE;
  if (expedition.equipment.weapon.condition === "broken") return 0;
  const conditionPenalty = expedition.equipment.weapon.condition === "damaged" ? -2 : 0;
  const raw = Math.max(1, base + conditionPenalty + ability(expedition, "damage_boost") + firstStrikeBonus(expedition) + lowOxygenDamageBonus(expedition));
  const overclocked = !expedition.battle?.firstStrikeUsed && ability(expedition, "overclock") > 0
    ? Math.floor(raw * 1.5)
    : raw;
  return enemy && isWeaknessHit(expedition, enemy) ? Math.floor(overclocked * 1.5) : overclocked;
}

function isWeaknessHit(expedition: ExpeditionState, enemy: EnemyState): boolean {
  const el = expedition.equipment.weapon.element;
  if (el === undefined || expedition.equipment.weapon.condition === "broken") return false;
  return ENEMY_DEFINITIONS[enemy.kind].weakness === el || (expedition.battle?.weaknessGranted ?? false);
}

function scanBonus(expedition: ExpeditionState): number {
  return expedition.equipment.tool.condition !== "broken" ? (expedition.equipment.tool.stats.scanBonus ?? 0) : 0;
}

function alertNearbyEnemies(expedition: ExpeditionState, position: Position, radius = 5): ExpeditionState {
  const battleId = expedition.battle?.enemyId;
  const enemies = expedition.enemies.map((enemy) =>
    !enemy.alert && enemy.id !== battleId && manhattan(enemy.position, position) <= radius
      ? { ...enemy, alert: true }
      : enemy
  );
  return { ...expedition, enemies };
}

function advanceSubObjective(sub: SubObjective | null, kind: SubObjectiveKind): SubObjective | null {
  if (!sub || sub.complete || sub.kind !== kind) return sub;
  const progress = sub.progress + 1;
  const complete = progress >= sub.target;
  return { ...sub, progress, complete };
}

function armorReduction(expedition: ExpeditionState): number {
  const base = expedition.equipment.armor.stats.armor ?? 1;
  if (expedition.equipment.armor.condition === "broken") return -1;
  const conditionPenalty = expedition.equipment.armor.condition === "damaged" ? -1 : 0;
  return Math.max(0, base + conditionPenalty + ability(expedition, "armor_plating") + lowHpGuardBonus(expedition));
}

function rewardFor(enemy: EnemyState, expedition: ExpeditionState) {
  const bonus = ability(expedition, "salvage_bonus");
  if (enemy.kind === "worker_robot") {
    const scrap = 4 + Math.floor(Math.random() * 5) + bonus;
    return { resources: { scrap }, message: `スクラップ ${scrap} を回収。` };
  }
  if (enemy.kind === "security_drone") {
    const scrap = 2 + Math.floor(Math.random() * 4) + bonus;
    const dataCores = Math.random() < 0.35 ? 1 : 0;
    return { resources: { scrap, dataCores }, message: `スクラップ ${scrap}${dataCores ? "、データコア 1" : ""} を回収。` };
  }
  if (enemy.kind === "armored_sentinel") {
    const scrap = 5 + Math.floor(Math.random() * 5) + bonus;
    return { resources: { scrap, dataCores: 1 }, item: null, message: `スクラップ ${scrap}、データコア 1 を回収。` };
  }
  if (enemy.kind === "corrupted_drone") {
    const scrap = 3 + Math.floor(Math.random() * 3) + bonus;
    const energyCells = Math.random() < 0.55 ? 1 : 0;
    return { resources: { scrap, energyCells }, item: null, message: `スクラップ ${scrap}${energyCells ? "、エネルギーセル 1" : ""} を回収。` };
  }
  if (enemy.kind === "bio_mass") {
    const item = { id: `bio-mass-${Date.now()}`, type: "damaged_blueprint" as const, rarityHint: "rare" as const, sourceZone: "deep" as const };
    return { resources: { scrap: 8 + bonus }, item, message: "希少な設計図を回収。" };
  }
  const item = Math.random() < 0.3 ? { id: `bio-artifact-${Date.now()}`, type: "artifact" as const, rarityHint: "uncommon" as const, sourceZone: "deep" as const } : null;
  return { resources: { scrap: 3 + bonus }, item, message: item ? "未解析遺物を回収。" : `スクラップ ${3 + bonus} を回収。` };
}

function moveEnemies(expedition: ExpeditionState): ExpeditionState {
  const occupied = new Set(expedition.enemies.map((enemy) => keyOf(enemy.position)));
  const enemies = expedition.enemies.map((enemy) => {
    const moveChance = enemy.kind === "bio_mass" ? 0.35 : 0.55;
    if (!enemy.alert && Math.random() >= moveChance) return enemy;
    occupied.delete(keyOf(enemy.position));
    const candidates = directions().map((delta) => ({ x: enemy.position.x + delta.x, y: enemy.position.y + delta.y })).filter((position) => isWalkable(expedition, position) && !occupied.has(keyOf(position)));
    const nextPosition = enemy.alert ? nearest(candidates, expedition.player.position) : chooseEnemyMove(enemy, candidates, expedition.player.position);
    occupied.add(keyOf(nextPosition));
    return { ...enemy, position: nextPosition };
  });
  const moved = { ...expedition, enemies };
  const attacker = enemyAt(enemies, expedition.player.position);
  if (!attacker) return moved;
  const entry = logEntry(moved.turn, `${ENEMY_DEFINITIONS[attacker.kind].name}が接触してきた。`, "danger");
  const withBattle = { ...moved, battle: { enemyId: attacker.id, scanned: false, weaknessGranted: false, firstStrikeUsed: false, dodgeUsed: false }, log: [entry, ...moved.log].slice(0, 8) };
  return alertNearbyEnemies(withBattle, expedition.player.position);
}

function chooseEnemyMove(enemy: EnemyState, candidates: Position[], player: Position): Position {
  if (candidates.length === 0) return enemy.position;
  if (enemy.kind === "worker_robot" || enemy.kind === "armored_sentinel" || enemy.kind === "bio_mass") return nearest(candidates, player);
  if (enemy.kind === "security_drone" || enemy.kind === "corrupted_drone") return manhattan(enemy.position, player) <= 4 ? farthest(candidates, player) : pick(candidates);
  return Math.random() < 0.7 ? nearest(candidates, player) : pick(candidates);
}

function eventIntro(kind: ChoiceEventKind): string {
  if (kind === "decompression_trap") return "減圧区画を検出。慎重に密封するか、強行突破するか選べる。";
  if (kind === "spark_trap") return "電磁反応区画を検出。慎重に処理するか、強行するか選べる。";
  return `${eventName(kind)}を検出。慎重処理か強行処理を選べる。`;
}

function eventName(kind: ChoiceEventKind): string {
  return {
    sealed_bulkhead: "封鎖隔壁",
    power_relay: "不安定な電力リレー",
    salvage_bay: "散乱した回収区画",
    decompression_trap: "減圧区画",
    spark_trap: "電磁反応区画",
    plasma_conduit: "高圧プラズマ導管",
    reactor_core: "炉心制御コンソール",
  }[kind];
}

function eventReward(kind: ChoiceEventKind, careful: boolean, success: boolean) {
  if (!success) return { resources: {}, item: null, message: "処理に失敗した。" };
  if (kind === "power_relay") return { resources: { energyCells: careful ? 1 : 2 }, item: null, message: `エネルギーセル ${careful ? 1 : 2} を回収。` };
  if (kind === "sealed_bulkhead") return { resources: { dataCores: 1, scrap: careful ? 4 : 8 }, item: null, message: `データコア 1 とスクラップ ${careful ? 4 : 8} を回収。` };
  if (kind === "plasma_conduit") return { resources: { energyCells: careful ? 2 : 3 }, item: null, message: `エネルギーセル ${careful ? 2 : 3} を回収。` };
  if (kind === "reactor_core") {
    const item = { id: `reactor-${Date.now()}`, type: "damaged_blueprint" as const, rarityHint: "rare" as const, sourceZone: "deep" as const };
    return { resources: { dataCores: careful ? 2 : 3, energyCells: careful ? 1 : 2 }, item, message: `データコア ${careful ? 2 : 3}、エネルギーセル ${careful ? 1 : 2}、希少設計図を回収。` };
  }
  return { resources: { scrap: careful ? 10 : 16 }, item: !careful && Math.random() < 0.35 ? { id: `event-blueprint-${Date.now()}`, type: "damaged_blueprint" as const, rarityHint: "uncommon" as const, sourceZone: "mid" as const } : null, message: `スクラップ ${careful ? 10 : 16} を回収。` };
}

function useTelepad(expedition: ExpeditionState, telepadId: string): ExpeditionState {
  const nextObjects = expedition.objects.map((obj) => obj.id === telepadId ? { ...obj, used: true } : obj);
  const destinations: Position[] = [];
  for (const room of expedition.map.rooms) {
    if (room.zone === "start") continue;
    for (let y = room.y; y < room.y + room.height; y++) {
      for (let x = room.x; x < room.x + room.width; x++) {
        const pos = { x, y };
        if (expedition.map.tiles[y]?.[x]?.kind === "floor" && !enemyAt(expedition.enemies, pos) && !samePosition(pos, expedition.player.position)) {
          destinations.push(pos);
        }
      }
    }
  }
  if (destinations.length === 0) {
    return spendTurn({ ...expedition, objects: nextObjects }, "転送先を確立できない。", "warning");
  }
  const destination = pick(destinations);
  const destinationDark = expedition.map.tiles[destination.y]?.[destination.x]?.dark === true;
  const teleported = updateVisibility({ ...expedition, objects: nextObjects, player: { ...expedition.player, position: destination } });
  return spendTurn(teleported, destinationDark ? "転送パッドが起動。暗闇区画へ強制転送された。" : "転送パッドが起動。別区画へ強制転送された。", "warning");
}

function degradeEquipment(equipment: ExpeditionState["equipment"], slot: "weapon" | "armor" | "tool") {
  const current = equipment[slot].condition;
  const nextCondition: EquipmentCondition = current === "normal" ? "damaged" : current === "damaged" ? "broken" : "broken";
  return { ...equipment, [slot]: { ...equipment[slot], condition: nextCondition } };
}

function ability(expedition: ExpeditionState, kind: EquipmentAbilityKind): number {
  return ([expedition.equipment.weapon, expedition.equipment.armor, expedition.equipment.tool] as const).filter((item) => item.condition !== "broken" && item.ability.kind === kind).reduce((total, item) => total + item.ability.value, 0);
}

function firstStrikeBonus(expedition: ExpeditionState): number { return expedition.battle?.firstStrikeUsed ? 0 : ability(expedition, "first_strike"); }
function lowHpGuardBonus(expedition: ExpeditionState): number { return expedition.player.hp <= 10 ? ability(expedition, "low_hp_guard") : 0; }
function lowOxygenDamageBonus(expedition: ExpeditionState): number { return expedition.player.oxygen <= 30 ? ability(expedition, "low_oxygen_damage") : 0; }
function hasAdjacentEnemy(expedition: ExpeditionState): boolean { return expedition.enemies.some((enemy) => manhattan(enemy.position, expedition.player.position) <= 1); }
function nearest(candidates: Position[], target: Position): Position { return [...candidates].sort((a, b) => manhattan(a, target) - manhattan(b, target))[0]; }
function farthest(candidates: Position[], target: Position): Position { return [...candidates].sort((a, b) => manhattan(b, target) - manhattan(a, target))[0]; }
function pick<T>(items: T[]): T { return items[Math.floor(Math.random() * items.length)]; }
function directions(): Position[] { return [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }]; }
function vectorFor(direction: Direction): Position { return direction === "north" ? { x: 0, y: -1 } : direction === "east" ? { x: 1, y: 0 } : direction === "south" ? { x: 0, y: 1 } : { x: -1, y: 0 }; }
function turnLeft(direction: Direction): Direction { return { north: "west", west: "south", south: "east", east: "north" }[direction] as Direction; }
function turnRight(direction: Direction): Direction { return { north: "east", east: "south", south: "west", west: "north" }[direction] as Direction; }
function forwardPosition(expedition: ExpeditionState): Position { const vector = vectorFor(expedition.player.facing); return { x: expedition.player.position.x + vector.x, y: expedition.player.position.y + vector.y }; }
function retreatOneTile(expedition: ExpeditionState) { const vector = vectorFor(expedition.player.facing); const back = { x: expedition.player.position.x - vector.x, y: expedition.player.position.y - vector.y }; return { ...expedition.player, position: isWalkable(expedition, back) ? back : expedition.player.position }; }
function isWalkable(expedition: ExpeditionState, position: Position): boolean { return expedition.map.tiles[position.y]?.[position.x]?.kind === "floor"; }
function enemyAt(enemies: EnemyState[], position: Position): EnemyState | undefined { return enemies.find((enemy) => samePosition(enemy.position, position)); }
function samePosition(a: Position, b: Position): boolean { return a.x === b.x && a.y === b.y; }
function manhattan(a: Position, b: Position): number { return Math.abs(a.x - b.x) + Math.abs(a.y - b.y); }
function keyOf(position: Position): string { return `${position.x},${position.y}`; }
function addResources(resources: Resources, patch: Partial<Resources>): Resources { return { scrap: Math.max(0, resources.scrap + (patch.scrap ?? 0)), dataCores: Math.max(0, resources.dataCores + (patch.dataCores ?? 0)), energyCells: Math.max(0, resources.energyCells + (patch.energyCells ?? 0)), medPacks: Math.max(0, resources.medPacks + (patch.medPacks ?? 0)), oxygenCartridges: Math.max(0, resources.oxygenCartridges + (patch.oxygenCartridges ?? 0)) }; }
function logEntry(turn: number, message: string, tone: ExpeditionLogEntry["tone"]): ExpeditionLogEntry { return { turn, message, tone }; }

import { createEmptyResources } from "./initialState";
import { updateVisibility } from "./actions";
import { generateExpeditionMap } from "./mapGenerator";
import { INITIAL_PLAYER } from "./rules";
import type { EquipmentSet, ExpeditionState, SaveData, SubObjective, SubObjectiveKind } from "./types";

export function createExpedition(save: SaveData, depth: 1 | 2 | 3 = 1): ExpeditionState {
  const generated = generateExpeditionMap(depth);
  const medicalLevel = save.base.facilities.medicalBay.level;
  const controlLevel = save.base.facilities.controlRoom.level;
  const workshopLevel = save.base.facilities.workshop.level;
  const maxHp = medicalLevel >= 2 ? INITIAL_PLAYER.maxHp + 10 : INITIAL_PLAYER.maxHp;
  const maxOxygen =
    controlLevel >= 2 ? INITIAL_PLAYER.maxOxygen + 20 : INITIAL_PLAYER.maxOxygen;
  const supplies = createEmptyResources();
  supplies.medPacks = medicalLevel >= 3 ? 2 : 1;
  supplies.oxygenCartridges = 1;

  return updateVisibility({
    status: "exploring",
    depth,
    turn: 0,
    map: generated.map,
    player: {
      position: generated.map.startPosition,
      facing: "north",
      hp: maxHp,
      maxHp,
      oxygen: maxOxygen,
      maxOxygen,
      oxygenLeakTurns: 0,
    },
    equipment: workshopLevel >= 3 ? autoNormalizeOne(save.base.equipment) : cloneEquipment(save.base.equipment),
    battle: null,
    pendingEvent: null,
    enemies: generated.enemies,
    objects: generated.objects,
    carried: {
      resources: supplies,
      unidentifiedItems: [],
      logs: [],
    },
    log: [
      {
        turn: 0,
        message: "探索班を移民船の接続区画へ投入した。帰還地点を確保済み。",
        tone: "info",
      },
    ],
    defeatedEnemies: 0,
    returnCharge: 0,
    returnChargeRequired: controlLevel >= 3 ? 1 : controlLevel >= 2 ? 2 : 3,
    objectiveComplete: false,
    subObjective: generateSubObjective(depth),
  });
}

function generateSubObjective(depth: 1 | 2 | 3): SubObjective {
  const kinds: SubObjectiveKind[] = ["kill_enemies", "open_containers", "inspect_terminals"];
  const kind = kinds[Math.floor(Math.random() * kinds.length)];
  if (kind === "kill_enemies") {
    const target = depth === 3 ? 5 : depth === 2 ? 4 : 3;
    const bonus = 20 + depth * 10;
    return { kind, label: `敵を ${target} 体撃破`, target, progress: 0, complete: false, reward: { scrap: bonus }, rewardLabel: `スクラップ ${bonus}` };
  }
  if (kind === "open_containers") {
    return { kind, label: "補給コンテナを 3 個開封", target: 3, progress: 0, complete: false, reward: { dataCores: 1, scrap: 15 }, rewardLabel: "データコア 1、スクラップ 15" };
  }
  return { kind, label: "端末を 2 基解析", target: 2, progress: 0, complete: false, reward: { dataCores: 2 }, rewardLabel: "データコア 2" };
}

function cloneEquipment(equipment: EquipmentSet): EquipmentSet {
  return {
    weapon: { ...equipment.weapon },
    armor: { ...equipment.armor },
    tool: { ...equipment.tool },
  };
}

function autoNormalizeOne(equipment: EquipmentSet): EquipmentSet {
  const next = cloneEquipment(equipment);
  const damagedSlot = (["weapon", "armor", "tool"] as const).find(
    (slot) => next[slot].condition === "damaged"
  );

  if (damagedSlot) {
    next[damagedSlot] = { ...next[damagedSlot], condition: "normal" };
  }

  return next;
}


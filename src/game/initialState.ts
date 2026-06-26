import type { EquipmentItem, EquipmentSet, Resources, SaveData } from "./types";

export function createEmptyResources(): Resources {
  return {
    scrap: 0,
    dataCores: 0,
    energyCells: 0,
    medPacks: 0,
    oxygenCartridges: 0,
  };
}

export function createInitialEquipment(): EquipmentSet {
  return {
    weapon: createStarterEquipment("weapon"),
    armor: createStarterEquipment("armor"),
    tool: createStarterEquipment("tool"),
  };
}

function createStarterEquipment(kind: EquipmentItem["kind"]): EquipmentItem {
  if (kind === "weapon") {
    return {
      id: "pulse_pistol",
      name: "パルスピストル",
      kind,
      condition: "normal",
      rarity: "common",
      stats: { attack: 6 },
      ability: { kind: "first_strike", label: "初撃補正 +2", value: 2 },
    };
  }

  if (kind === "armor") {
    return {
      id: "exploration_suit",
      name: "探索スーツ",
      kind,
      condition: "normal",
      rarity: "common",
      stats: { armor: 1 },
      ability: { kind: "low_hp_guard", label: "危機防御 +2", value: 2 },
    };
  }

  return {
    id: "basic_scanner",
    name: "簡易スキャナー",
    kind,
    condition: "normal",
    rarity: "common",
    stats: { scanBonus: 0 },
    ability: { kind: "scan_reroll", label: "調査再試行", value: 1 },
  };
}

export function createInitialSave(): SaveData {
  return {
    version: 1,
    routeKeys: 0,
    base: {
      name: "Silent Ark",
      resources: {
        scrap: 20,
        dataCores: 0,
        energyCells: 0,
        medPacks: 0,
        oxygenCartridges: 0,
      },
      facilities: {
        medicalBay: { level: 1 },
        workshop: { level: 1 },
        controlRoom: { level: 1 },
      },
      equipment: createInitialEquipment(),
      inventory: {
        unidentifiedItems: [],
        equipmentItems: [],
      },
    },
    codex: {
      discoveredLogs: [],
      analyzedItems: [],
    },
    statistics: {
      expeditionsStarted: 0,
      expeditionsReturned: 0,
      expeditionsFailed: 0,
      enemiesDefeated: 0,
      totalScrapRecovered: 0,
      totalDepthPoints: 0,
    },
  };
}


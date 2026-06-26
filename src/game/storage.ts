import { createInitialEquipment, createInitialSave } from "./initialState";
import type { EquipmentItem, SaveData } from "./types";

export type ScoreRecord = {
  score: number;
  date: string;
  successRate: number;
  enemiesDefeated: number;
  totalUpgrades: number;
  expeditionsStarted: number;
  expeditionsReturned: number;
  finalEquipment: { weapon: string; armor: string; tool: string };
};

const SCORES_KEY = "sf-dungeon-crawl:scores:v1";

export function loadScores(): ScoreRecord[] {
  try {
    const raw = window.localStorage.getItem(SCORES_KEY);
    return raw ? (JSON.parse(raw) as ScoreRecord[]) : [];
  } catch {
    return [];
  }
}

export function addScore(record: ScoreRecord): ScoreRecord[] {
  const updated = [...loadScores(), record]
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);
  window.localStorage.setItem(SCORES_KEY, JSON.stringify(updated));
  return updated;
}

const SAVE_KEY = "sf-dungeon-crawl:save:v1";

export function loadSave(): SaveData {
  const raw = window.localStorage.getItem(SAVE_KEY);

  if (!raw) {
    return createInitialSave();
  }

  try {
    const parsed = JSON.parse(raw) as SaveData;
    return parsed.version === 1 ? normalizeSave(parsed) : createInitialSave();
  } catch {
    return createInitialSave();
  }
}

export function saveGame(save: SaveData): void {
  window.localStorage.setItem(SAVE_KEY, JSON.stringify(normalizeSave(save)));
}

export function clearSave(): void {
  window.localStorage.removeItem(SAVE_KEY);
}

function normalizeSave(save: SaveData): SaveData {
  const fallbackEquipment = createInitialEquipment();
  return {
    ...save,
    routeKeys: save.routeKeys ?? 0,
    statistics: {
      ...save.statistics,
      totalDepthPoints: save.statistics?.totalDepthPoints ?? 0,
    },
    base: {
      ...save.base,
      equipment: {
        weapon: normalizeEquipment(save.base.equipment?.weapon, fallbackEquipment.weapon),
        armor: normalizeEquipment(save.base.equipment?.armor, fallbackEquipment.armor),
        tool: normalizeEquipment(save.base.equipment?.tool, fallbackEquipment.tool),
      },
      inventory: {
        unidentifiedItems: save.base.inventory?.unidentifiedItems ?? [],
        equipmentItems: (save.base.inventory?.equipmentItems ?? []).map((item) =>
          normalizeEquipment(item, fallbackEquipment[item.kind])
        ),
      },
    },
  };
}

function normalizeEquipment(item: Partial<EquipmentItem> | undefined, fallback: EquipmentItem): EquipmentItem {
  return {
    ...fallback,
    ...item,
    condition: item?.condition ?? fallback.condition,
    rarity: item?.rarity ?? fallback.rarity,
    stats: { ...fallback.stats, ...(item?.stats ?? {}) },
    ability: item?.ability ?? fallback.ability,
    upgrades: item?.upgrades ?? [],
  };
}

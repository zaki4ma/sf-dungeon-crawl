import type { ElementType, EnemyKind, FacilityId, Resources } from "./types";

export const ELEMENT_LABELS: Record<ElementType, string> = {
  electric: "電撃",
  heat: "熱",
  impact: "衝撃",
  acid: "酸",
};

export const ROUTE_KEY_GOAL = 7;
export const DEPTH_UNLOCK: Record<2 | 3, number> = { 2: 2, 3: 4 };

export const INITIAL_PLAYER = {
  maxHp: 30,
  maxOxygen: 100,
  oxygenPerAction: 1,
  oxygenDepletedDamage: 2,
  medPackHeal: 15,
  oxygenCartridgeRestore: 30,
} as const;

export const MAP_RULES = {
  width: 28,
  height: 18,
  minRooms: 4,
  maxRooms: 6,
  minRoomWidth: 4,
  maxRoomWidth: 8,
  minRoomHeight: 3,
  maxRoomHeight: 6,
} as const;

export const ENEMY_DEFINITIONS: Record<
  EnemyKind,
  {
    name: string;
    maxHp: number;
    damage: number;
    range: number;
    hint: string;
    weakness?: ElementType;
  }
> = {
  worker_robot: {
    name: "暴走作業ロボット",
    maxHp: 12,
    damage: 4,
    range: 1,
    hint: "装甲は薄い。スクラップを落としやすい。",
    weakness: "electric",
  },
  security_drone: {
    name: "保安ドローン",
    maxHp: 8,
    damage: 3,
    range: 3,
    hint: "射撃型。データコアを持つことがある。",
    weakness: "electric",
  },
  mutant_creature: {
    name: "変異船内生物",
    maxHp: 10,
    damage: 3,
    range: 1,
    hint: "酸素漏れを誘発する危険がある。",
    weakness: "heat",
  },
  armored_sentinel: {
    name: "装甲哨戒機",
    maxHp: 14,
    damage: 5,
    range: 1,
    hint: "装甲は厚いが動きは遅い。データコアを必ず落とす。",
    weakness: "impact",
  },
  corrupted_drone: {
    name: "腐食した警備ドローン",
    maxHp: 14,
    damage: 5,
    range: 4,
    hint: "遠距離攻撃型。エネルギーセルを持つ。",
    weakness: "electric",
  },
  bio_mass: {
    name: "変異生体塊",
    maxHp: 20,
    damage: 10,
    range: 1,
    hint: "巨大な変異体。動きは遅いが撃破すると希少な遺物を落とす。",
    weakness: "heat",
  },
};

export const FACILITY_DEFINITIONS: Array<{
  id: FacilityId;
  name: string;
  shortName: string;
  description: string;
  effects: Record<1 | 2 | 3, string>;
  upgradeCosts: Partial<Record<2 | 3, Partial<Resources>>>;
}> = [
  {
    id: "medicalBay",
    name: "医療区画",
    shortName: "医療",
    description: "帰還後のHP回復と探索開始時の医療支援を担当する。",
    effects: {
      1: "帰還後にHPを最大まで回復できる。",
      2: "最大HP +10。",
      3: "探索開始時に医療ナノパックを1個追加支給。",
    },
    upgradeCosts: {
      2: { scrap: 30, medPacks: 1 },
      3: { scrap: 60, dataCores: 1 },
    },
  },
  {
    id: "workshop",
    name: "工房",
    shortName: "工房",
    description: "武器、防具、ツールの修理と初期状態の安定化を担当する。",
    effects: {
      1: "スクラップを消費して装備を修理できる。",
      2: "修理コスト -25%。Uncommon装備の強化が可能になる。",
      3: "探索開始時、破損していない損傷装備を1つ正常化。Rare・Unique装備の強化が可能になる。",
    },
    upgradeCosts: {
      2: { scrap: 40, energyCells: 1 },
      3: { scrap: 80, energyCells: 1 },
    },
  },
  {
    id: "controlRoom",
    name: "管制室",
    shortName: "管制",
    description: "探索開始、酸素支援、未解析アイテム解析を担当する。",
    effects: {
      1: "CommonとUncommonの未解析アイテムを解析できる。暗号化データ解析：コア1＋セル1（コア×1を交換）。",
      2: "最大酸素 +20、解析コスト -25%。暗号化データ解析：コア2取得（純増）。",
      3: "探索失敗時に所持スクラップの25%を回収。暗号化データ解析：コア2＋セル1取得。",
    },
    upgradeCosts: {
      2: { scrap: 50, dataCores: 1 },
      3: { scrap: 90, dataCores: 2 },
    },
  },
];

export const RESOURCE_LABELS: Record<keyof Resources, string> = {
  scrap: "スクラップ",
  dataCores: "データコア",
  energyCells: "エネルギーセル",
  medPacks: "医療ナノパック",
  oxygenCartridges: "酸素カートリッジ",
};

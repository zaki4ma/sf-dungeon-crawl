export type SaveData = {
  version: 1;
  routeKeys: number;
  base: BaseState;
  codex: CodexState;
  statistics: StatisticsState;
};

export type BaseState = {
  name: string;
  resources: Resources;
  facilities: Facilities;
  equipment: EquipmentSet;
  inventory: BaseInventory;
};

export type Resources = {
  scrap: number;
  dataCores: number;
  energyCells: number;
  medPacks: number;
  oxygenCartridges: number;
};

export type Facilities = {
  medicalBay: FacilityState;
  workshop: FacilityState;
  controlRoom: FacilityState;
};

export type FacilityId = keyof Facilities;

export type FacilityState = {
  level: 1 | 2 | 3;
};

export type EquipmentCondition = "normal" | "damaged" | "broken";
export type EquipmentRarity = "common" | "uncommon" | "rare" | "unique";
export type ElementType = "electric" | "heat" | "impact" | "acid";

export type EquipmentUpgradeKind = "stat" | "ability";

export type EquipmentAbilityKind =
  | "damage_boost"
  | "armor_plating"
  | "scanner_focus"
  | "oxygen_saver"
  | "salvage_bonus"
  | "med_efficiency"
  | "first_strike"
  | "low_hp_guard"
  | "low_oxygen_damage"
  | "scan_reroll"
  | "overclock"
  | "dodge_module";

export type EquipmentAbility = {
  kind: EquipmentAbilityKind;
  label: string;
  value: number;
};

export type EquipmentStats = {
  attack?: number;
  armor?: number;
  scanBonus?: number;
};

export type EquipmentSet = {
  weapon: EquipmentItem;
  armor: EquipmentItem;
  tool: EquipmentItem;
};

export type EquipmentSlot = keyof EquipmentSet;

export type EquipmentItem = {
  id: string;
  name: string;
  kind: "weapon" | "armor" | "tool";
  condition: EquipmentCondition;
  rarity: EquipmentRarity;
  stats: EquipmentStats;
  ability: EquipmentAbility;
  element?: ElementType;
  upgrades?: EquipmentUpgradeKind[];
};

export type BaseInventory = {
  unidentifiedItems: UnidentifiedItem[];
  equipmentItems: EquipmentItem[];
};

export type UnidentifiedItem = {
  id: string;
  type: "artifact" | "encrypted_data" | "damaged_blueprint";
  rarityHint: "common" | "uncommon" | "rare";
  sourceZone: "start" | "mid" | "deep";
};

export type CodexState = {
  discoveredLogs: string[];
  analyzedItems: string[];
};

export type StatisticsState = {
  expeditionsStarted: number;
  expeditionsReturned: number;
  expeditionsFailed: number;
  enemiesDefeated: number;
  totalScrapRecovered: number;
  totalDepthPoints: number;
};

export type ExpeditionState = {
  status: "exploring" | "returned" | "failed";
  depth: 1 | 2 | 3;
  turn: number;
  map: DungeonMap;
  player: ExpeditionPlayerState;
  equipment: EquipmentSet;
  battle: BattleState | null;
  pendingEvent: ChoiceEventState | null;
  enemies: EnemyState[];
  objects: MapObjectState[];
  carried: CarriedInventory;
  log: ExpeditionLogEntry[];
  defeatedEnemies: number;
  returnCharge: number;
  returnChargeRequired: number;
  objectiveComplete: boolean;
  subObjective: SubObjective | null;
};

export type ChoiceEventKind = "sealed_bulkhead" | "power_relay" | "salvage_bay" | "plasma_conduit" | "reactor_core" | "decompression_trap" | "spark_trap";
export type ChoiceEventOption = "careful" | "force" | "leave";

export type ChoiceEventState = {
  objectId: string;
  kind: ChoiceEventKind;
};

export type ExpeditionPlayerState = {
  position: Position;
  facing: Direction;
  hp: number;
  maxHp: number;
  oxygen: number;
  maxOxygen: number;
  oxygenLeakTurns: number;
};

export type Position = {
  x: number;
  y: number;
};

export type Direction = "north" | "east" | "south" | "west";

export type CarriedInventory = {
  resources: Resources;
  unidentifiedItems: UnidentifiedItem[];
  logs: string[];
};

export type SubObjectiveKind = "kill_enemies" | "open_containers" | "inspect_terminals";

export type SubObjective = {
  kind: SubObjectiveKind;
  label: string;
  target: number;
  progress: number;
  complete: boolean;
  reward: Partial<Resources>;
  rewardLabel: string;
};

export type DungeonMap = {
  width: number;
  height: number;
  tiles: Tile[][];
  startPosition: Position;
  returnPosition: Position;
  rooms: Room[];
};

export type Tile = {
  kind: "wall" | "floor" | "door";
  seen: boolean;
  visible: boolean;
  dark?: boolean;
};

export type Room = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  zone: "start" | "mid" | "deep";
};

export type EnemyKind = "worker_robot" | "security_drone" | "mutant_creature" | "armored_sentinel" | "corrupted_drone" | "bio_mass";

export type EnemyState = {
  id: string;
  kind: EnemyKind;
  position: Position;
  hp: number;
  maxHp: number;
  alert: boolean;
};

export type BattleState = {
  enemyId: string;
  scanned: boolean;
  weaknessGranted: boolean;
  firstStrikeUsed: boolean;
  dodgeUsed: boolean;
};

export type MapObjectKind =
  | "container"
  | "terminal"
  | "decompression_trap"
  | "spark_trap"
  | "oxygen_cartridge"
  | "med_pack"
  | "unidentified_item"
  | "choice_event"
  | "mission_terminal"
  | "telepad";

export type MapObjectState = {
  id: string;
  kind: MapObjectKind;
  position: Position;
  used: boolean;
  eventKind?: ChoiceEventKind;
};

export type ExpeditionLogEntry = {
  turn: number;
  message: string;
  tone: "info" | "warning" | "danger" | "reward";
};

export type PlayerAction =
  | { type: "step_forward" }
  | { type: "step_backward" }
  | { type: "turn_left" }
  | { type: "turn_right" }
  | { type: "attack"; targetId: string }
  | { type: "scan"; targetId: string }
  | { type: "flee" }
  | { type: "inspect"; objectId: string }
  | { type: "event_choice"; choice: ChoiceEventOption }
  | { type: "use_item"; itemId: "med_pack" | "oxygen_cartridge" }
  | { type: "wait" }
  | { type: "return_to_base" };

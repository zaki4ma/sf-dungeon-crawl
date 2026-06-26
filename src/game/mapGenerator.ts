import { ENEMY_DEFINITIONS, MAP_RULES } from "./rules";
import type {
  DungeonMap,
  EnemyKind,
  EnemyState,
  MapObjectKind,
  MapObjectState,
  Position,
  Room,
  Tile,
} from "./types";

type GeneratedMapContent = {
  map: DungeonMap;
  enemies: EnemyState[];
  objects: MapObjectState[];
};

type MutableTile = Tile;

export function generateExpeditionMap(depth: 1 | 2 | 3 = 1): GeneratedMapContent {
  const tiles = createWallMap();
  const rooms = createRooms(depth);

  for (const room of rooms) {
    carveRoom(tiles, room);
  }

  for (let index = 1; index < rooms.length; index += 1) {
    connectRooms(tiles, rooms[index - 1], rooms[index]);
  }

  assignRoomZones(rooms);
  placeDoors(tiles, rooms, depth);
  if (depth >= 3) markDarkZones(tiles, rooms);

  const startPosition = centerOf(rooms[0]);
  const occupied = new Set<string>([keyOf(startPosition)]);
  const enemies = placeEnemies(rooms, occupied, depth);
  const objects = placeObjects(rooms, occupied, depth);

  return {
    map: {
      width: MAP_RULES.width,
      height: MAP_RULES.height,
      tiles,
      startPosition,
      returnPosition: startPosition,
      rooms,
    },
    enemies,
    objects,
  };
}

function createWallMap(): MutableTile[][] {
  return Array.from({ length: MAP_RULES.height }, () =>
    Array.from({ length: MAP_RULES.width }, () => ({
      kind: "wall" as const,
      seen: false,
      visible: false,
    }))
  );
}

function createRooms(depth: 1 | 2 | 3 = 1): Room[] {
  const minRooms = depth === 3 ? 6 : depth === 2 ? 5 : MAP_RULES.minRooms;
  const maxRooms = depth === 3 ? 8 : depth === 2 ? 7 : MAP_RULES.maxRooms;
  const targetCount = randomInt(minRooms, maxRooms);
  const rooms: Room[] = [];
  let attempts = 0;

  while (rooms.length < targetCount && attempts < 120) {
    attempts += 1;
    const width = randomInt(MAP_RULES.minRoomWidth, MAP_RULES.maxRoomWidth);
    const height = randomInt(MAP_RULES.minRoomHeight, MAP_RULES.maxRoomHeight);
    const x = randomInt(1, MAP_RULES.width - width - 2);
    const y = randomInt(1, MAP_RULES.height - height - 2);
    const room: Room = {
      id: `room-${rooms.length + 1}`,
      x,
      y,
      width,
      height,
      zone: "mid",
    };

    if (rooms.every((existing) => !roomsOverlap(room, existing))) {
      rooms.push(room);
    }
  }

  if (rooms.length < 2) {
    return fallbackRooms();
  }

  return rooms;
}

function fallbackRooms(): Room[] {
  return [
    { id: "room-1", x: 2, y: 2, width: 6, height: 5, zone: "start" },
    { id: "room-2", x: 12, y: 4, width: 7, height: 4, zone: "mid" },
    { id: "room-3", x: 18, y: 11, width: 7, height: 5, zone: "deep" },
    { id: "room-4", x: 4, y: 11, width: 6, height: 4, zone: "mid" },
  ];
}

function roomsOverlap(a: Room, b: Room): boolean {
  return !(
    a.x + a.width + 1 < b.x ||
    b.x + b.width + 1 < a.x ||
    a.y + a.height + 1 < b.y ||
    b.y + b.height + 1 < a.y
  );
}

function carveRoom(tiles: MutableTile[][], room: Room): void {
  for (let y = room.y; y < room.y + room.height; y += 1) {
    for (let x = room.x; x < room.x + room.width; x += 1) {
      tiles[y][x].kind = "floor";
    }
  }
}

function connectRooms(tiles: MutableTile[][], a: Room, b: Room): void {
  const start = centerOf(a);
  const end = centerOf(b);

  for (const x of rangeBetween(start.x, end.x)) {
    tiles[start.y][x].kind = "floor";
  }

  for (const y of rangeBetween(start.y, end.y)) {
    tiles[y][end.x].kind = "floor";
  }
}

function assignRoomZones(rooms: Room[]): void {
  const start = centerOf(rooms[0]);
  const farthest = rooms.reduce((current, room) =>
    distance(start, centerOf(room)) > distance(start, centerOf(current))
      ? room
      : current
  );

  for (const room of rooms) {
    room.zone = room.id === rooms[0].id ? "start" : "mid";
  }

  farthest.zone = "deep";
}

function placeEnemies(rooms: Room[], occupied: Set<string>, depth: 1 | 2 | 3): EnemyState[] {
  const enemyKinds: EnemyKind[] =
    depth === 3
      ? ["armored_sentinel", "corrupted_drone", "mutant_creature", "armored_sentinel"]
      : depth === 2
        ? ["worker_robot", "armored_sentinel", "security_drone", "mutant_creature"]
        : ["worker_robot", "worker_robot", "security_drone", "mutant_creature"];

  const minCount = depth === 3 ? 6 : depth === 2 ? 5 : 4;
  const maxCount = depth === 3 ? Math.min(10, rooms.length + 4) : depth === 2 ? Math.min(8, rooms.length + 3) : Math.min(7, rooms.length + 2);
  const targetCount = randomInt(minCount, Math.max(minCount, maxCount));
  const hpScale = depth === 3 ? 2.0 : depth === 2 ? 1.5 : 1.0;
  const enemies: EnemyState[] = [];
  const nonStartRooms = rooms.filter((candidate) => candidate.zone !== "start");

  if (depth === 3) {
    const deepRoom = rooms.find((room) => room.zone === "deep") ?? pickRoom(nonStartRooms);
    const position = pickFreePosition(deepRoom, occupied);
    const definition = ENEMY_DEFINITIONS["bio_mass"];
    const scaledHp = Math.round(definition.maxHp * hpScale);
    enemies.push({ id: "enemy-boss", kind: "bio_mass", position, hp: scaledHp, maxHp: scaledHp, alert: false });
  }

  for (let index = 0; index < targetCount; index += 1) {
    const room = pickRoom(nonStartRooms);
    const position = pickFreePosition(room, occupied);
    const kind = enemyKinds[index % enemyKinds.length];
    const definition = ENEMY_DEFINITIONS[kind];
    const scaledHp = Math.round(definition.maxHp * hpScale);
    enemies.push({ id: `enemy-${index + 1}`, kind, position, hp: scaledHp, maxHp: scaledHp, alert: false });
  }

  return enemies;
}

function placeDoors(tiles: MutableTile[][], rooms: Room[], depth: 1 | 2 | 3): void {
  if (depth < 2) return;
  const doorChance = depth === 3 ? 0.7 : 0.5;
  for (let i = 1; i < rooms.length; i++) {
    if (Math.random() >= doorChance) continue;
    const a = rooms[i - 1];
    const b = rooms[i];
    const start = centerOf(a);
    const end = centerOf(b);
    let doorX: number;
    let doorY: number;
    if (start.x === end.x) {
      doorX = start.x;
      doorY = Math.floor((start.y + end.y) / 2);
    } else if (start.y === end.y) {
      doorX = Math.floor((start.x + end.x) / 2);
      doorY = start.y;
    } else {
      doorX = end.x;
      doorY = start.y;
    }
    if (!isInsideAnyRoom(rooms, doorX, doorY) && tiles[doorY]?.[doorX]?.kind === "floor") {
      tiles[doorY][doorX].kind = "door";
    }
  }
}

function isInsideAnyRoom(rooms: Room[], x: number, y: number): boolean {
  return rooms.some((room) => x >= room.x && x < room.x + room.width && y >= room.y && y < room.y + room.height);
}

function markDarkZones(tiles: MutableTile[][], rooms: Room[]): void {
  for (const room of rooms) {
    if (room.zone === "deep" || (room.zone === "mid" && Math.random() < 0.4)) {
      for (let y = room.y; y < room.y + room.height; y++) {
        for (let x = room.x; x < room.x + room.width; x++) {
          if (tiles[y]?.[x]?.kind === "floor") {
            tiles[y][x].dark = true;
          }
        }
      }
    }
  }
}

function placeObjects(rooms: Room[], occupied: Set<string>, depth: 1 | 2 | 3): MapObjectState[] {
  const objects: MapObjectState[] = [];
  const plan: Array<{ kind: MapObjectKind; count: number; deepOnly?: boolean }> = [
    { kind: "container", count: randomInt(4, 6) },
    { kind: "terminal", count: randomInt(2, 3) },
    { kind: "decompression_trap", count: randomInt(depth >= 2 ? 2 : 1, depth >= 3 ? 4 : depth === 2 ? 3 : 2) },
    { kind: "spark_trap", count: randomInt(depth >= 2 ? 2 : 1, depth >= 3 ? 3 : depth === 2 ? 3 : 2) },
    { kind: "oxygen_cartridge", count: randomInt(1, 2) },
    { kind: "med_pack", count: randomInt(0, 1) },
    { kind: "unidentified_item", count: randomInt(depth >= 3 ? 3 : depth === 2 ? 2 : 1, depth >= 3 ? 5 : depth === 2 ? 4 : 3), deepOnly: true },
    { kind: "choice_event", count: randomInt(depth >= 3 ? 3 : depth === 2 ? 3 : 2, depth >= 3 ? 5 : depth === 2 ? 4 : 3) },
    { kind: "mission_terminal", count: 1, deepOnly: true },
    ...(depth >= 2 ? [{ kind: "telepad" as const, count: randomInt(1, 2) }] : []),
  ];

  for (const item of plan) {
    for (let index = 0; index < item.count; index += 1) {
      const candidates = rooms.filter((room) =>
        item.deepOnly ? room.zone !== "start" : true
      );
      const room = pickRoom(candidates);
      const position = pickFreePosition(room, occupied);
      objects.push({
        id: `${item.kind}-${objects.length + 1}`,
        kind: item.kind,
        position,
        used: false,
        eventKind: item.kind === "choice_event" ? pickEventKind(depth) : undefined,
      });
    }
  }

  return objects;
}

function pickRoom(rooms: Room[]): Room {
  return rooms[randomInt(0, rooms.length - 1)];
}

function pickFreePosition(room: Room, occupied: Set<string>): Position {
  for (let attempts = 0; attempts < 80; attempts += 1) {
    const position = {
      x: randomInt(room.x, room.x + room.width - 1),
      y: randomInt(room.y, room.y + room.height - 1),
    };
    const key = keyOf(position);

    if (!occupied.has(key)) {
      occupied.add(key);
      return position;
    }
  }

  const fallback = centerOf(room);
  occupied.add(keyOf(fallback));
  return fallback;
}

function centerOf(room: Room): Position {
  return {
    x: Math.floor(room.x + room.width / 2),
    y: Math.floor(room.y + room.height / 2),
  };
}

function rangeBetween(a: number, b: number): number[] {
  const min = Math.min(a, b);
  const max = Math.max(a, b);
  return Array.from({ length: max - min + 1 }, (_, index) => min + index);
}

function distance(a: Position, b: Position): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function keyOf(position: Position): string {
  return `${position.x},${position.y}`;
}

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pickEventKind(depth: 1 | 2 | 3 = 1) {
  const kinds =
    depth === 3
      ? ["sealed_bulkhead", "power_relay", "salvage_bay", "plasma_conduit", "reactor_core"] as const
      : depth === 2
        ? ["sealed_bulkhead", "power_relay", "salvage_bay", "plasma_conduit"] as const
        : ["sealed_bulkhead", "power_relay", "salvage_bay"] as const;
  return kinds[randomInt(0, kinds.length - 1)];
}

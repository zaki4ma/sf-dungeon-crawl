import { useEffect, useRef } from "react";
import * as THREE from "three";
import { Crosshair, Home, Radar } from "lucide-react";
import { applyPlayerAction } from "../game/actions";
import { ELEMENT_LABELS, ENEMY_DEFINITIONS } from "../game/rules";
import type {
  Direction,
  DungeonMap,
  EnemyState,
  ExpeditionState,
  EnemyKind,
  MapObjectState,
  MapObjectKind,
  PlayerAction,
  Position,
} from "../game/types";

type ExpeditionViewProps = {
  expedition: ExpeditionState;
  onChange: (expedition: ExpeditionState) => void;
};

type ForwardCell = {
  tileKind: "wall" | "floor" | "door";
  enemy?: EnemyState;
  object?: MapObjectState;
  returnBeacon?: true;
};

type Rect = { tl: Point; tr: Point; br: Point; bl: Point };
type Point = { x: number; y: number };

type SceneEntity = {
  cell: ForwardCell;
  key: string;
  placement: "front-near" | "front-far" | "left-near" | "right-near" | "left-far" | "right-far";
};
const ENEMY_IMAGE: Record<EnemyKind, string> = {
  worker_robot: "/assets/entities/enemies/worker_robot.png",
  security_drone: "/assets/entities/enemies/security_drone.png",
  mutant_creature: "/assets/entities/enemies/mutant_creature.png",
  armored_sentinel: "/assets/entities/enemies/armored_sentinel.png",
  corrupted_drone: "/assets/entities/enemies/corrupted_drone.png",
  bio_mass: "/assets/entities/enemies/bio_mass.png",
};

const OBJECT_IMAGE: Record<MapObjectKind, string> = {
  container: "/assets/entities/objects/container.svg",
  terminal: "/assets/entities/objects/terminal.svg",
  decompression_trap: "/assets/entities/objects/decompression_trap.svg",
  spark_trap: "/assets/entities/objects/spark_trap.svg",
  oxygen_cartridge: "/assets/entities/objects/oxygen_cartridge.svg",
  med_pack: "/assets/entities/objects/med_pack.svg",
  unidentified_item: "/assets/entities/objects/unidentified_item.svg",
  choice_event: "/assets/entities/objects/choice_event.svg",
  mission_terminal: "/assets/entities/objects/mission_terminal.svg",
  telepad: "/assets/entities/objects/telepad.svg",
};

export function ExpeditionView({ expedition, onChange }: ExpeditionViewProps) {
  const currentEnemy = expedition.battle
    ? expedition.enemies.find((enemy) => enemy.id === expedition.battle?.enemyId)
    : null;

  function act(action: PlayerAction) {
    onChange(applyPlayerAction(expedition, action));
  }

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const action = actionForKey(event.key, expedition);
      if (!action) return;

      event.preventDefault();
      onChange(applyPlayerAction(expedition, action));
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [expedition, onChange]);

  return (
    <main className="shell">
      <header className="top-bar">
        <div>
          <p className="eyebrow">Expedition</p>
          <h1>移民船 接続区画</h1>
        </div>
      </header>

      <section className="expedition-layout">
        <aside className="status-panel">
          <div className="expedition-stats" aria-label="探索状態">
            <span className={expedition.player.hp <= 10 ? "is-danger" : ""}>
              HP {expedition.player.hp}/{expedition.player.maxHp}
            </span>
            <span className={expedition.player.oxygen <= 10 ? "is-danger" : expedition.player.oxygen <= 30 ? "is-warning" : ""}>
              O2 {expedition.player.oxygen}/{expedition.player.maxOxygen}
            </span>
            <span>Turn {expedition.turn}</span>
            <span>{directionLabel(expedition.player.facing)}</span>
            <span>Scrap {expedition.carried.resources.scrap}</span>
          </div>
          {expedition.pendingEvent ? (
            <EventPanel expedition={expedition} onAction={act} />
          ) : currentEnemy ? (
            <BattlePanel enemy={currentEnemy} expedition={expedition} onAction={act} />
          ) : (
            <ExplorePanel expedition={expedition} onAction={act} />
          )}
        </aside>

        <section className="first-person-panel" aria-label="一人称ビュー">
          <FirstPersonView expedition={expedition} />
        </section>

        <aside className="expedition-right">
          <MiniMap
            enemies={expedition.enemies}
            map={expedition.map}
            objects={expedition.objects}
            playerFacing={expedition.player.facing}
            playerPosition={expedition.player.position}
          />
          <div className="expedition-log">
            {expedition.log.map((entry) => (
              <p className={`log-entry log-${entry.tone}`} key={`${entry.turn}-${entry.message}`}>
                [{entry.turn}] {entry.message}
              </p>
            ))}
          </div>
        </aside>
      </section>
    </main>
  );
}

function ExplorePanel({
  expedition,
  onAction,
}: {
  expedition: ExpeditionState;
  onAction: (action: PlayerAction) => void;
}) {
  const forward = describeForwardCell(expedition, 1);
  const left = describeRelativeCell(expedition, 0, -1);
  const right = describeRelativeCell(expedition, 0, 1);
  const canReturn = samePosition(expedition.player.position, expedition.map.returnPosition);

  return (
    <>
      <div className="panel-heading">
        <Radar size={20} />
        <h2>探索管制</h2>
      </div>
      <dl>
        <div>
          <dt>位置</dt>
          <dd>{expedition.player.position.x}, {expedition.player.position.y}</dd>
        </div>
        <div>
          <dt>方角</dt>
          <dd>{directionLabel(expedition.player.facing)}</dd>
        </div>
        <div>
          <dt>正面</dt>
          <dd>{forwardLabel(forward)}</dd>
        </div>
        <div>
          <dt>左 / 右</dt>
          <dd>{sideLabel(left)} / {sideLabel(right)}</dd>
        </div>
        <div>
          <dt>目標</dt>
          <dd>{expedition.objectiveComplete ? "航路キー回収済み" : "深部端末を探す"}</dd>
        </div>
        {expedition.subObjective && (
          <div>
            <dt>指令</dt>
            <dd className={expedition.subObjective.complete ? "sub-objective-complete" : ""}>
              {expedition.subObjective.label} ({expedition.subObjective.progress}/{expedition.subObjective.target})
              {expedition.subObjective.complete && " ✓"}
            </dd>
          </div>
        )}
        {expedition.enemies.some((e) => e.alert) && (
          <div>
            <dt>警戒</dt>
            <dd className="is-danger">{expedition.enemies.filter((e) => e.alert).length} 体が追跡中</dd>
          </div>
        )}
        <div>
          <dt>帰還同期</dt>
          <dd>{expedition.returnCharge}/{expedition.returnChargeRequired}</dd>
        </div>
        <div>
          <dt>所持品</dt>
          <dd>M {expedition.carried.resources.medPacks} / O2 {expedition.carried.resources.oxygenCartridges}</dd>
        </div>
        <div>
          <dt>装備</dt>
          <dd>
            {conditionLabel(expedition.equipment.weapon.condition)}
            {expedition.equipment.weapon.element && (
              <span className={`element-tag element-${expedition.equipment.weapon.element}`}>{ELEMENT_LABELS[expedition.equipment.weapon.element]}</span>
            )}
            {" / "}{conditionLabel(expedition.equipment.armor.condition)}
            {" / "}{conditionLabel(expedition.equipment.tool.condition)}
          </dd>
        </div>
      </dl>

      <div className="command-grid">
        <button onClick={() => onAction({ type: "turn_left" })}>左旋回 A</button>
        <button disabled={forward.tileKind !== "floor"} onClick={() => onAction({ type: "step_forward" })}>前進 W</button>
        <button onClick={() => onAction({ type: "turn_right" })}>右旋回 D</button>
        <button onClick={() => onAction({ type: "step_backward" })}>後退 S</button>
        <button disabled={!forward.object} onClick={() => onAction({ type: "inspect", objectId: "forward" })}>調査 E</button>
        <button onClick={() => onAction({ type: "wait" })}>待機 Space</button>
        <button disabled={expedition.carried.resources.medPacks <= 0} onClick={() => onAction({ type: "use_item", itemId: "med_pack" })}>医療 M</button>
        <button disabled={expedition.carried.resources.oxygenCartridges <= 0} onClick={() => onAction({ type: "use_item", itemId: "oxygen_cartridge" })}>酸素 O</button>
        <button disabled={!canReturn} onClick={() => onAction({ type: "return_to_base" })}>
          <Home size={14} /> 帰還 R
        </button>
      </div>
    </>
  );
}

function EventPanel({
  expedition,
  onAction,
}: {
  expedition: ExpeditionState;
  onAction: (action: PlayerAction) => void;
}) {
  const event = expedition.pendingEvent;
  if (!event) return null;

  return (
    <>
      <div className="panel-heading">
        <Radar size={20} />
        <h2>区画イベント</h2>
      </div>
      <p className="event-text">{eventDescription(event.kind)}</p>
      <div className="command-grid">
        <button onClick={() => onAction({ type: "event_choice", choice: "careful" })}>慎重処理</button>
        <button onClick={() => onAction({ type: "event_choice", choice: "force" })}>強行処理</button>
        <button onClick={() => onAction({ type: "event_choice", choice: "leave" })}>離れる</button>
      </div>
    </>
  );
}
function BattlePanel({
  enemy,
  expedition,
  onAction,
}: {
  enemy: EnemyState;
  expedition: ExpeditionState;
  onAction: (action: PlayerAction) => void;
}) {
  const definition = ENEMY_DEFINITIONS[enemy.kind];

  return (
    <>
      <div className="panel-heading">
        <Crosshair size={20} />
        <h2>戦闘遭遇</h2>
      </div>
      <dl>
        <div>
          <dt>敵性体</dt>
          <dd>{definition.name}</dd>
        </div>
        <div>
          <dt>HP</dt>
          <dd>{expedition.battle?.scanned ? `${enemy.hp} / ${enemy.maxHp}` : "未スキャン"}</dd>
        </div>
        {expedition.battle?.scanned && definition.weakness && (
          <div>
            <dt>弱点</dt>
            <dd className={`weakness-tag element-${definition.weakness}`}>{ELEMENT_LABELS[definition.weakness]}</dd>
          </div>
        )}
        {expedition.battle?.weaknessGranted && expedition.equipment.weapon.element && (
          <div>
            <dt>付与弱点</dt>
            <dd className={`weakness-tag element-${expedition.equipment.weapon.element}`}>{ELEMENT_LABELS[expedition.equipment.weapon.element]}</dd>
          </div>
        )}
        {expedition.battle?.scanned && (
          <div>
            <dt>情報</dt>
            <dd className="scan-hint">{definition.hint}</dd>
          </div>
        )}
        <div>
          <dt>目標</dt>
          <dd>{expedition.objectiveComplete ? "航路キー回収済み" : "深部端末を探す"}</dd>
        </div>
        {expedition.subObjective && (
          <div>
            <dt>指令</dt>
            <dd className={expedition.subObjective.complete ? "sub-objective-complete" : ""}>
              {expedition.subObjective.label} ({expedition.subObjective.progress}/{expedition.subObjective.target})
              {expedition.subObjective.complete && " ✓"}
            </dd>
          </div>
        )}
        {expedition.enemies.some((e) => e.alert) && (
          <div>
            <dt>警戒</dt>
            <dd className="is-danger">{expedition.enemies.filter((e) => e.alert).length} 体が追跡中</dd>
          </div>
        )}
        <div>
          <dt>帰還同期</dt>
          <dd>{expedition.returnCharge}/{expedition.returnChargeRequired}</dd>
        </div>
        <div>
          <dt>所持品</dt>
          <dd>M {expedition.carried.resources.medPacks} / O2 {expedition.carried.resources.oxygenCartridges}</dd>
        </div>
      </dl>

      <div className="command-grid">
        <button onClick={() => onAction({ type: "attack", targetId: enemy.id })}>攻撃 F</button>
        <button disabled={expedition.battle?.scanned} onClick={() => onAction({ type: "scan", targetId: enemy.id })}>スキャン E</button>
        <button disabled={expedition.carried.resources.medPacks <= 0} onClick={() => onAction({ type: "use_item", itemId: "med_pack" })}>医療 M</button>
        <button disabled={expedition.carried.resources.oxygenCartridges <= 0} onClick={() => onAction({ type: "use_item", itemId: "oxygen_cartridge" })}>酸素 O</button>
        <button onClick={() => onAction({ type: "flee" })}>逃走 Q</button>
      </div>
    </>
  );
}

function FirstPersonView({ expedition }: { expedition: ExpeditionState }) {
  const enemy = expedition.battle
    ? expedition.enemies.find((candidate) => candidate.id === expedition.battle?.enemyId)
    : null;
  const entities = visibleSceneEntities(expedition);
  const currentTile = expedition.map.tiles[expedition.player.position.y]?.[expedition.player.position.x];
  const forward = describeForwardCell(expedition, 1);
  const left = describeRelativeCell(expedition, 0, -1);
  const right = describeRelativeCell(expedition, 0, 1);
  const viewportClassName = [
    "viewport",
    "viewport-filled",
    enemy ? "viewport-battle" : "",
    currentTile?.dark ? "viewport-dark-zone" : "",
    forward.tileKind === "door" ? "viewport-front-door" : "",
    left.tileKind === "floor" ? "viewport-left-open" : "",
    right.tileKind === "floor" ? "viewport-right-open" : "",
  ].filter(Boolean).join(" ");

  return (
    <div className={viewportClassName}>
      <DungeonScene3D expedition={expedition} />
      <div className="viewport-overlay">
        {enemy ? (
          <div className="enemy-card">
            <img alt="" className="enemy-portrait" src={ENEMY_IMAGE[enemy.kind]} />
            <strong>{ENEMY_DEFINITIONS[enemy.kind].name}</strong>
          </div>
        ) : (
          entities.map((entity) => <SceneEntityToken entity={entity} key={entity.key} />)
        )}
      </div>
    </div>
  );
}

function DungeonScene3D({ expedition }: { expedition: ExpeditionState }) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const width = Math.max(host.clientWidth, 320);
    const height = Math.max(host.clientHeight, 320);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x020607, 1);
    host.appendChild(renderer.domElement);

    const currentTile = expedition.map.tiles[expedition.player.position.y]?.[expedition.player.position.x];
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(currentTile?.dark ? 0x05080a : 0x0b181b);
    scene.fog = new THREE.Fog(currentTile?.dark ? 0x05080a : 0x102428, currentTile?.dark ? 2.6 : 8.5, currentTile?.dark ? 9.5 : 18.5);

    const camera = new THREE.PerspectiveCamera(63, width / height, 0.05, 30);
    camera.position.set(0, 0.05, 0.45);
    camera.lookAt(0, -0.02, -6.8);

    const loader = new THREE.TextureLoader();
    const texture = (url: string, repeatX = 1, repeatY = 1) => {
      const map = loader.load(url, () => renderer.render(scene, camera));
      map.colorSpace = THREE.SRGBColorSpace;
      map.wrapS = THREE.RepeatWrapping;
      map.wrapT = THREE.RepeatWrapping;
      map.repeat.set(repeatX, repeatY);
      map.anisotropy = renderer.capabilities.getMaxAnisotropy();
      return map;
    };

    const floorMap = texture('/assets/dungeon-floor-texture.png', 1.2, 2.4);
    const wallMap = texture('/assets/dungeon-wall-texture.png', 1.2, 1);
    const sideWallMap = texture('/assets/dungeon-side-wall-texture.png', 1.8, 1);
    const ceilingMap = texture('/assets/dungeon-ceiling-texture.png', 1.2, 2.1);
    const doorMap = texture('/assets/dungeon-front-door.png', 1, 1);
    const darkMap = texture('/assets/dungeon-dark-zone.png', 1, 1);
    const fogMap = texture('/assets/dungeon-distance-fog.png', 1, 1);

    const makeMaterial = (map: THREE.Texture, color: number, roughness = 0.82) => new THREE.MeshStandardMaterial({
      map,
      color,
      roughness,
      metalness: 0.22,
      side: THREE.DoubleSide,
    });

    const floorMaterial = makeMaterial(floorMap, currentTile?.dark ? 0x6b7475 : 0xc0d5d6, 0.74);
    const wallMaterial = makeMaterial(wallMap, currentTile?.dark ? 0x687476 : 0xb3cbcb, 0.86);
    const sideMaterial = makeMaterial(sideWallMap, currentTile?.dark ? 0x647072 : 0xb8cece, 0.86);
    const ceilingMaterial = makeMaterial(ceilingMap, currentTile?.dark ? 0x566164 : 0xa4babc, 0.9);
    const frontMaterial = makeMaterial(wallMap.clone(), currentTile?.dark ? 0x5b686a : 0xaec6c8, 0.9);
    const doorMaterial = makeMaterial(doorMap, currentTile?.dark ? 0x718184 : 0xd4eeee, 0.8);
    const darknessMaterial = new THREE.MeshBasicMaterial({ map: darkMap, color: 0x2f3b43, transparent: true, opacity: currentTile?.dark ? 0.58 : 0.22, side: THREE.DoubleSide });
    const fogMaterial = new THREE.MeshBasicMaterial({ map: fogMap, color: currentTile?.dark ? 0x0a0a0a : 0x3a3a3a, transparent: true, opacity: currentTile?.dark ? 0.82 : 0.74, depthWrite: false, side: THREE.DoubleSide });

    const tileSize = 2.25;   // 前後・左右ともに同一サイズ
    const corridorHeight = 2.35;
    const halfH = corridorHeight / 2;
    const maxFwd = 4;   // 最大前方視認タイル数
    const maxSide = 3;  // 最大左右視認タイル数

    const tileKindAt = (forwardDistance: number, sideOffset: number) => {
      const forward = vectorFor(expedition.player.facing);
      const side = sideVectorFor(expedition.player.facing);
      const x = expedition.player.position.x + forward.x * forwardDistance + side.x * sideOffset;
      const y = expedition.player.position.y + forward.y * forwardDistance + side.y * sideOffset;
      return expedition.map.tiles[y]?.[x]?.kind ?? "wall";
    };

    const addPlane = (mesh: THREE.Mesh, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, rz);
      scene.add(mesh);
      return mesh;
    };

    const addFloor = (x: number, z: number, width: number, depth: number, material: THREE.Material) => {
      addPlane(new THREE.Mesh(new THREE.PlaneGeometry(width, depth), material), x, -halfH, z, -Math.PI / 2);
    };

    const addCeiling = (x: number, z: number, width: number, depth: number) => {
      addPlane(new THREE.Mesh(new THREE.PlaneGeometry(width, depth), ceilingMaterial), x, halfH, z, Math.PI / 2);
    };

    const addSideWall = (x: number, z: number, depth: number, side: -1 | 1, material: THREE.Material) => {
      addPlane(new THREE.Mesh(new THREE.PlaneGeometry(depth, corridorHeight), material), x, 0, z, 0, side === -1 ? Math.PI / 2 : -Math.PI / 2);
    };

    // タイルベース描画: 各タイルを独立してレンダリング
    // 各タイルが floor/door なら床・天井を配置し、4辺の隣接タイルを見て壁/ドアを配置する
    for (let f = 0; f < maxFwd; f++) {
      for (let s = -maxSide; s <= maxSide; s++) {
        const kind = tileKindAt(f, s);
        if (kind === "wall") continue;

        const cx = s * tileSize;
        const cz = -(f * tileSize + tileSize / 2);

        addFloor(cx, cz, tileSize, tileSize, floorMaterial);
        addCeiling(cx, cz, tileSize, tileSize);

        // 左壁: 左隣が壁なら壁パネルを配置
        if (tileKindAt(f, s - 1) === "wall") {
          addSideWall(cx - tileSize / 2, cz, tileSize, -1, wallMaterial);
        }
        // 右壁: 右隣が壁なら壁パネルを配置
        if (tileKindAt(f, s + 1) === "wall") {
          addSideWall(cx + tileSize / 2, cz, tileSize, 1, wallMaterial);
        }
        // 前壁: 前方タイルが壁またはドアなら正面パネルを配置
        const fwdKind = tileKindAt(f + 1, s);
        if (fwdKind !== "floor") {
          const wz = -(f + 1) * tileSize;
          if (fwdKind === "door") {
            addPlane(new THREE.Mesh(new THREE.PlaneGeometry(tileSize, corridorHeight), frontMaterial), cx, 0, wz);
            addPlane(new THREE.Mesh(new THREE.PlaneGeometry(tileSize * 0.66, corridorHeight * 0.82), doorMaterial), cx, -0.03, wz + 0.018);
          } else {
            addPlane(new THREE.Mesh(new THREE.PlaneGeometry(tileSize, corridorHeight), wallMaterial), cx, 0, wz);
          }
        }
      }
    }

    // 最奥に霧キャップ（視認範囲全幅をカバー）
    addPlane(new THREE.Mesh(new THREE.PlaneGeometry(tileSize * (2 * maxSide + 1) * 1.5, corridorHeight * 1.35), fogMaterial), 0, 0, -maxFwd * tileSize - 0.25);

    const ambient = new THREE.AmbientLight(currentTile?.dark ? 0x49686d : 0xa7c7cc, currentTile?.dark ? 0.36 : 0.82);
    scene.add(ambient);
    const key = new THREE.PointLight(0x8ffff7, currentTile?.dark ? 1.15 : 2.9, 9.5, 1.35);
    key.position.set(0, halfH - 0.28, -1.15);
    scene.add(key);
    const far = new THREE.PointLight(0xffc779, currentTile?.dark ? 0.38 : 1.0, 11, 1.9);
    far.position.set(0.8, 0.2, -5.4);
    scene.add(far);

    const resizeObserver = new ResizeObserver(([entry]) => {
      const nextWidth = Math.max(entry.contentRect.width, 320);
      const nextHeight = Math.max(entry.contentRect.height, 320);
      renderer.setSize(nextWidth, nextHeight);
      camera.aspect = nextWidth / nextHeight;
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    });
    resizeObserver.observe(host);
    renderer.render(scene, camera);

    return () => {
      resizeObserver.disconnect();
      if (host.contains(renderer.domElement)) host.removeChild(renderer.domElement);
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose();
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          materials.forEach((material) => material.dispose());
        }
      });
      [floorMap, wallMap, sideWallMap, ceilingMap, doorMap, darkMap, fogMap].forEach((map) => map.dispose());
      renderer.dispose();
    };
  }, [expedition]);

  return <div className="three-viewport" ref={hostRef} aria-hidden="true" />;
}
function DungeonScene({ expedition }: { expedition: ExpeditionState }) {
  const depths = [
    { near: rectForDepth(0), far: rectForDepth(1), distance: 1 },
    { near: rectForDepth(1), far: rectForDepth(2), distance: 2 },
    { near: rectForDepth(2), far: rectForDepth(3), distance: 3 },
  ];
  const blockedAt = firstBlockedDistance(expedition, 4);
  const blockedKind = blockedAt !== null ? frontBlockingKind(expedition, blockedAt) : null;

  return (
    <svg className="wireframe filled-scene" viewBox="0 0 1000 600" role="img" aria-label="疑似3Dマップ">
      <defs>
        <pattern id="floorTexture" width="240" height="240" patternUnits="userSpaceOnUse">
          <image href="/assets/dungeon-floor-texture.png" width="240" height="240" preserveAspectRatio="xMidYMid slice" />
        </pattern>
        <pattern id="wallTexture" width="260" height="260" patternUnits="userSpaceOnUse">
          <image href="/assets/dungeon-wall-texture.png" width="260" height="260" preserveAspectRatio="xMidYMid slice" />
        </pattern>
        <pattern id="sideWallTexture" width="240" height="240" patternUnits="userSpaceOnUse" patternTransform="rotate(90)">
          <image href="/assets/dungeon-side-wall-texture.png" width="240" height="240" preserveAspectRatio="xMidYMid slice" />
        </pattern>
        <pattern id="ceilingTexture" width="240" height="240" patternUnits="userSpaceOnUse">
          <image href="/assets/dungeon-ceiling-texture.png" width="240" height="240" preserveAspectRatio="xMidYMid slice" />
        </pattern>
        <pattern id="frontDoorTexture" width="180" height="180" patternUnits="userSpaceOnUse">
          <image href="/assets/dungeon-front-door.png" width="180" height="180" preserveAspectRatio="xMidYMid slice" />
        </pattern>
        <pattern id="floorGrid" width="52" height="52" patternUnits="userSpaceOnUse">
          <path d="M 52 0 L 0 0 0 52" fill="none" stroke="rgba(155,228,221,0.18)" strokeWidth="2" />
        </pattern>
      </defs>
      <rect className="scene-bg" x="0" y="0" width="1000" height="600" />
      <g className="scene-vanishing-lines" aria-hidden="true">
        <line x1="30" y1="580" x2="500" y2="300" />
        <line x1="970" y1="580" x2="500" y2="300" />
        <line x1="30" y1="20" x2="500" y2="300" />
        <line x1="970" y1="20" x2="500" y2="300" />
      </g>
      {depths.map(({ near, far, distance }) => {
        if (blockedAt !== null && distance > blockedAt) return null;

        const sideDistance = distance - 1;
        const leftWall = isWallAt(expedition, relativePosition(expedition, sideDistance, -1));
        const rightWall = isWallAt(expedition, relativePosition(expedition, sideDistance, 1));
        const frontWall = blockedAt === distance;

        return (
          <g key={distance} className={`scene-depth scene-depth-${distance}`}>
            {!frontWall && (
              <>
                <polygon className="scene-floor" points={points([near.bl, near.br, far.br, far.bl])} />
                <polygon className="scene-floor-grid" points={points([near.bl, near.br, far.br, far.bl])} />
                <polygon className="scene-ceiling" points={points([near.tl, far.tl, far.tr, near.tr])} />
              </>
            )}
            {leftWall ? (
              <polygon className="scene-wall scene-wall-left" points={points([near.tl, near.bl, far.bl, far.tl])} />
            ) : (
              <SideOpeningPanel side="left" near={near} far={far} distance={distance} />
            )}
            {rightWall ? (
              <polygon className="scene-wall scene-wall-right" points={points([near.tr, far.tr, far.br, near.br])} />
            ) : (
              <SideOpeningPanel side="right" near={near} far={far} distance={distance} />
            )}
            {frontWall && blockedKind === "wall" && <polygon className="scene-front-wall" points={points([far.tl, far.tr, far.br, far.bl])} />}
            {frontWall && blockedKind === "door" && <DoorFrontPanel far={far} />}
            <polyline className="scene-edge" points={points([near.tl, far.tl, far.tr, near.tr])} />
            <polyline className="scene-edge" points={points([near.bl, far.bl, far.br, near.br])} />
          </g>
        );
      })}
    </svg>
  );
}

function SideOpeningPanel({
  distance,
  far,
  near,
  side,
}: {
  distance: number;
  far: Rect;
  near: Rect;
  side: "left" | "right";
}) {
  const isLeft = side === "left";
  const nearTop = isLeft ? near.tl : near.tr;
  const nearBottom = isLeft ? near.bl : near.br;
  const farTop = isLeft ? far.tl : far.tr;
  const farBottom = isLeft ? far.bl : far.br;
  const offset = isLeft ? -148 : 148;
  const extensionTop = { x: (nearTop.x + farTop.x) / 2 + offset, y: (nearTop.y + farTop.y) / 2 - 16 };
  const extensionBottom = { x: (nearBottom.x + farBottom.x) / 2 + offset, y: (nearBottom.y + farBottom.y) / 2 + 16 };

  return (
    <g className={`scene-side-opening scene-side-${side} scene-side-distance-${distance}`}>
      <polygon className="scene-opening-texture" points={points([nearTop, extensionTop, extensionBottom, nearBottom])} />
      <polygon className="scene-opening-shadow" points={points([nearTop, extensionTop, extensionBottom, nearBottom])} />
      <polyline className="scene-opening-inner" points={points([farTop, extensionTop, extensionBottom, farBottom])} />
      <line className="scene-opening-edge" x1={nearTop.x} x2={nearBottom.x} y1={nearTop.y} y2={nearBottom.y} />
      <polyline className="scene-opening-line" points={points([farTop, extensionTop, extensionBottom, farBottom])} />
    </g>
  );
}

function DoorFrontPanel({ far }: { far: Rect }) {
  const cx = (far.tl.x + far.tr.x) / 2;
  const cy = (far.tl.y + far.bl.y) / 2;
  const wallW = far.tr.x - far.tl.x;
  const wallH = far.bl.y - far.tl.y;
  const pw = wallW * 0.55;
  const ph = wallH * 0.82;
  const px = cx - pw / 2;
  const py = cy - ph / 2;

  return (
    <g>
      <polygon className="scene-front-wall" points={points([far.tl, far.tr, far.br, far.bl])} />
      <image className="scene-door-image" href="/assets/dungeon-front-door.png" x={px} y={py} width={pw} height={ph} preserveAspectRatio="xMidYMid slice" />
      <rect className="scene-door-panel" x={px} y={py} width={pw} height={ph} />
      <rect className="scene-door-frame" x={px} y={py} width={pw} height={ph} fill="none" />
      <line className="scene-door-center" x1={cx} y1={py + ph * 0.06} x2={cx} y2={py + ph * 0.94} />
      <line className="scene-door-detail" x1={px + pw * 0.1} y1={py + ph * 0.18} x2={px + pw * 0.9} y2={py + ph * 0.18} />
      <line className="scene-door-detail" x1={px + pw * 0.1} y1={py + ph * 0.82} x2={px + pw * 0.9} y2={py + ph * 0.82} />
    </g>
  );
}

function SceneEntityToken({ entity }: { entity: SceneEntity }) {
  const { enemy, object, returnBeacon } = entity.cell;
  const kind = enemy ? "enemy" : returnBeacon && !object ? "return" : "object";
  const symbol = enemy ? "!" : returnBeacon && !object ? "?" : objectSymbol(object?.kind ?? "container");
  const imageSrc = enemy ? ENEMY_IMAGE[enemy.kind] : object ? OBJECT_IMAGE[object.kind] : null;
  const label = enemy
    ? ENEMY_DEFINITIONS[enemy.kind].name
    : returnBeacon && !object
      ? "帰還地点"
      : object ? objectSignal(object.kind) : "";

  return (
    <div className={`scene-token scene-token-${kind} scene-token-${entity.placement}`}>
      <span>{imageSrc ? <img alt="" src={imageSrc} /> : symbol}</span>
      <small>{label}</small>
    </div>
  );
}

function visibleSceneEntities(expedition: ExpeditionState): SceneEntity[] {
  const blockedAt = firstBlockedDistance(expedition, 4);
  const entities: SceneEntity[] = [];

  for (const distance of [1, 2] as const) {
    if (blockedAt !== null && distance > blockedAt) continue;
    const front = describeForwardCell(expedition, distance);
    if (front.tileKind === "floor" && (front.enemy || front.object || front.returnBeacon)) {
      entities.push({
        cell: front,
        key: `front-${distance}`,
        placement: distance === 1 ? "front-near" : "front-far",
      });
    }

    if (front.tileKind !== "floor") continue;

    for (const side of [-1, 1] as const) {
      const sideCell = describeRelativeCell(expedition, distance, side);
      if (sideCell.tileKind === "floor" && (sideCell.enemy || sideCell.object || sideCell.returnBeacon)) {
        entities.push({
          cell: sideCell,
          key: `${distance}-${side}`,
          placement: side === -1
            ? distance === 1 ? "left-near" : "left-far"
            : distance === 1 ? "right-near" : "right-far",
        });
      }
    }
  }

  return entities;
}

function rectForDepth(depth: number): Rect {
  const rects: Rect[] = [
    { tl: { x: 30, y: 20 }, tr: { x: 970, y: 20 }, br: { x: 970, y: 580 }, bl: { x: 30, y: 580 } },
    { tl: { x: 250, y: 125 }, tr: { x: 750, y: 125 }, br: { x: 750, y: 475 }, bl: { x: 250, y: 475 } },
    { tl: { x: 385, y: 220 }, tr: { x: 615, y: 220 }, br: { x: 615, y: 380 }, bl: { x: 385, y: 380 } },
    { tl: { x: 465, y: 270 }, tr: { x: 535, y: 270 }, br: { x: 535, y: 330 }, bl: { x: 465, y: 330 } },
  ];
  return rects[depth];
}

function points(pointsToFormat: Point[]): string {
  return pointsToFormat.map((point) => `${point.x},${point.y}`).join(" ");
}

function firstBlockedDistance(expedition: ExpeditionState, maxDistance: number): number | null {
  for (let distance = 1; distance <= maxDistance; distance += 1) {
    if (describeForwardCell(expedition, distance).tileKind !== "floor") return distance;
  }
  return null;
}

function frontBlockingKind(expedition: ExpeditionState, distance: number): "wall" | "door" {
  const kind = describeForwardCell(expedition, distance).tileKind;
  return kind === "door" ? "door" : "wall";
}

function relativePosition(expedition: ExpeditionState, forwardDistance: number, sideOffset: -1 | 1): Position {
  const forward = vectorFor(expedition.player.facing);
  const side = sideVectorFor(expedition.player.facing);
  return {
    x: expedition.player.position.x + forward.x * forwardDistance + side.x * sideOffset,
    y: expedition.player.position.y + forward.y * forwardDistance + side.y * sideOffset,
  };
}

function isWallAt(expedition: ExpeditionState, position: Position): boolean {
  return expedition.map.tiles[position.y]?.[position.x]?.kind !== "floor";
}

function describeForwardCell(expedition: ExpeditionState, distance: number): ForwardCell {
  return describeRelativeCell(expedition, distance, 0);
}

function describeRelativeCell(expedition: ExpeditionState, forwardDistance: number, sideOffset: -1 | 0 | 1): ForwardCell {
  const forward = vectorFor(expedition.player.facing);
  const side = sideVectorFor(expedition.player.facing);
  const position = {
    x: expedition.player.position.x + forward.x * forwardDistance + side.x * sideOffset,
    y: expedition.player.position.y + forward.y * forwardDistance + side.y * sideOffset,
  };
  const tile = expedition.map.tiles[position.y]?.[position.x];
  const enemy = expedition.enemies.find((candidate) => samePosition(candidate.position, position));
  const object = expedition.objects.find((candidate) => !candidate.used && samePosition(candidate.position, position));
  const returnBeacon = samePosition(position, expedition.map.returnPosition) ? true : undefined;
  return { tileKind: tile?.kind ?? "wall", enemy, object, returnBeacon };
}

function MiniMap({
  enemies,
  map,
  objects,
  playerFacing,
  playerPosition,
}: {
  enemies: EnemyState[];
  map: DungeonMap;
  objects: MapObjectState[];
  playerFacing: Direction;
  playerPosition: Position;
}) {
  return (
    <div className="mini-map" style={{ gridTemplateColumns: `repeat(${map.width}, minmax(0, 1fr))` }}>
      {map.tiles.flatMap((row, y) =>
        row.map((tile, x) => {
          const position = { x, y };
          const enemy = enemies.find((candidate) => samePosition(candidate.position, position));
          const object = objects.find((candidate) => !candidate.used && samePosition(candidate.position, position));
          const isPlayer = samePosition(playerPosition, position);
          const isReturn = samePosition(map.returnPosition, position);

          const tileClass = !tile.seen && !isPlayer
            ? "tile-unseen"
            : tile.kind === "wall" ? "tile-wall"
            : tile.kind === "door" ? "tile-door"
            : tile.dark ? "tile-dark-floor"
            : "tile-floor";
          const markerClass = isPlayer ? "tile-player"
            : tile.visible && enemy ? "tile-enemy"
            : tile.visible && object ? "tile-object"
            : tile.seen && isReturn ? "tile-return"
            : "";
          const className = ["mini-tile", tileClass, markerClass].filter(Boolean).join(" ");
          const content = isPlayer ? facingSymbol(playerFacing)
            : tile.visible && object ? "?"
            : tile.visible && enemy ? "!"
            : "";

          return <div className={className} key={`${x}-${y}`}>{content}</div>;
        })
      )}
    </div>
  );
}

function samePosition(a: Position, b: Position): boolean {
  return a.x === b.x && a.y === b.y;
}

function vectorFor(direction: Direction): Position {
  switch (direction) {
    case "north": return { x: 0, y: -1 };
    case "east": return { x: 1, y: 0 };
    case "south": return { x: 0, y: 1 };
    case "west": return { x: -1, y: 0 };
  }
}

function sideVectorFor(direction: Direction): Position {
  switch (direction) {
    case "north": return { x: 1, y: 0 };
    case "east": return { x: 0, y: 1 };
    case "south": return { x: -1, y: 0 };
    case "west": return { x: 0, y: -1 };
  }
}

function objectSymbol(kind: MapObjectState["kind"]): string {
  if (kind === "mission_terminal") return "★";
  if (kind === "telepad") return "?";
  return "?";
}

function forwardLabel(slice: ForwardCell): string {
  if (slice.enemy) return ENEMY_DEFINITIONS[slice.enemy.kind].name;
  if (slice.object) return objectSignal(slice.object.kind);
  if (slice.tileKind === "door") return "隔壁扉 [前進で開放]";
  return slice.tileKind === "wall" ? "隔壁" : "通路";
}

function sideLabel(slice: ForwardCell): string {
  if (slice.enemy) return "敵反応";
  if (slice.object) return objectSignal(slice.object.kind);
  if (slice.tileKind === "door") return "扉";
  return slice.tileKind === "wall" ? "壁" : "通路";
}

function objectSignal(kind: MapObjectState["kind"]): string {
  switch (kind) {
    case "container": return "金属反応";
    case "terminal": return "通信反応";
    case "decompression_trap": return "異常圧";
    case "spark_trap": return "電磁反応";
    case "oxygen_cartridge":
    case "med_pack": return "補給反応";
    case "unidentified_item": return "未知反応";
    case "choice_event": return "不安定反応";
    case "mission_terminal": return "深部信号";
    case "telepad": return "転送反応";
  }
}

function eventDescription(kind: NonNullable<ExpeditionState["pendingEvent"]>["kind"]): string {
  return {
    sealed_bulkhead: "封鎖隔壁の奥に物資反応がある。慎重に開けるか、強行突破できる。",
    power_relay: "不安定な電力リレーが稼働している。時間をかけて切り離すか、強引に抜き取れる。",
    salvage_bay: "散乱した回収区画がある。慎重に選別するか、短時間でまとめて回収できる。",
    plasma_conduit: "高圧プラズマが噴出する導管がある。慎重に迂回してエネルギーを回収できる。",
    reactor_core: "深部の炉心制御コンソールが稼働している。慎重に操作するか、強行アクセスできる。",
    decompression_trap: "減圧区画を検出。慎重に密封（スクラップ15）するか、強行突破（スクラップ25・成功率55%）できる。失敗すると酸素漏れと防具損傷。",
    spark_trap: "電磁反応区画を検出。慎重に処理（セル1）するか、強行（セル2＋スクラップ10・成功率55%）できる。失敗するとHP-6とツール損傷。",
  }[kind];
}

function directionLabel(direction: Direction): string {
  return { north: "北", east: "東", south: "南", west: "西" }[direction];
}

function facingSymbol(direction: Direction): string {
  return { north: "N", east: "E", south: "S", west: "W" }[direction];
}

function conditionLabel(condition: ExpeditionState["equipment"]["weapon"]["condition"]): string {
  return condition === "normal" ? "NORMAL" : condition === "damaged" ? "DAMAGED" : "BROKEN";
}

function actionForKey(key: string, expedition: ExpeditionState): PlayerAction | null {
  const normalized = key.toLowerCase();
  const enemyId = expedition.battle?.enemyId;

  if (enemyId) {
    switch (normalized) {
      case "f":
      case "enter":
        return { type: "attack", targetId: enemyId };
      case "e":
        return expedition.battle?.scanned ? null : { type: "scan", targetId: enemyId };
      case "m":
        return { type: "use_item", itemId: "med_pack" };
      case "o":
        return { type: "use_item", itemId: "oxygen_cartridge" };
      case "q":
      case "escape":
        return { type: "flee" };
      default:
        return null;
    }
  }

  switch (normalized) {
    case "w":
    case "arrowup":
      return { type: "step_forward" };
    case "s":
    case "arrowdown":
      return { type: "step_backward" };
    case "a":
    case "arrowleft":
      return { type: "turn_left" };
    case "d":
    case "arrowright":
      return { type: "turn_right" };
    case " ":
      return { type: "wait" };
    case "e":
      return { type: "inspect", objectId: "forward" };
    case "m":
      return { type: "use_item", itemId: "med_pack" };
    case "o":
      return { type: "use_item", itemId: "oxygen_cartridge" };
    case "r":
      return { type: "return_to_base" };
    case "1":
      return expedition.pendingEvent ? { type: "event_choice", choice: "careful" } : null;
    case "2":
      return expedition.pendingEvent ? { type: "event_choice", choice: "force" } : null;
    case "3":
      return expedition.pendingEvent ? { type: "event_choice", choice: "leave" } : null;
    default:
      return null;
  }
}


























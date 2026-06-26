import { useMemo, useState } from "react";
import { Activity, Cpu, Hammer, HeartPulse, Info, Lock, Play, RotateCcw, Trophy, Wrench } from "lucide-react";
import { createExpedition } from "../game/expedition";
import { createInitialEquipment, createInitialSave } from "../game/initialState";
import { DEPTH_UNLOCK, ELEMENT_LABELS, FACILITY_DEFINITIONS, RESOURCE_LABELS, ROUTE_KEY_GOAL } from "../game/rules";
import { addScore, clearSave, loadSave, loadScores, saveGame } from "../game/storage";
import type { ScoreRecord } from "../game/storage";
import type {
  ElementType,
  EquipmentAbility,
  EquipmentAbilityKind,
  EquipmentCondition,
  EquipmentItem,
  EquipmentRarity,
  EquipmentSlot,
  EquipmentUpgradeKind,
  ExpeditionState,
  FacilityId,
  Resources,
  SaveData,
  UnidentifiedItem,
} from "../game/types";
import { ExpeditionView } from "./ExpeditionView";

type Screen = "home" | "expedition" | "result" | "victory" | "scores";
type AnalysisResult = {
  label: string;
  resources: Partial<Resources>;
  equipment?: EquipmentItem;
};

export function App() {
  const [save, setSave] = useState<SaveData>(() => loadSave());
  const [screen, setScreen] = useState<Screen>("home");
  const [selectedFacility, setSelectedFacility] = useState<FacilityId>("controlRoom");
  const [selectedDepth, setSelectedDepth] = useState<1 | 2 | 3>(1);
  const [expedition, setExpedition] = useState<ExpeditionState | null>(null);
  const [lastAnalysis, setLastAnalysis] = useState<string | null>(null);
  const [detailItem, setDetailItem] = useState<EquipmentItem | null>(null);
  const [scores, setScores] = useState<ScoreRecord[]>(() => loadScores());
  const result = useMemo(() => (expedition?.status !== "exploring" ? expedition : null), [expedition]);

  function persist(next: SaveData) {
    setSave(next);
    saveGame(next);
  }

  function startExpedition() {
    const depth: 1 | 2 | 3 =
      selectedDepth === 3 && save.routeKeys >= DEPTH_UNLOCK[3] ? 3
      : selectedDepth === 2 && save.routeKeys >= DEPTH_UNLOCK[2] ? 2
      : 1;
    const nextSave: SaveData = {
      ...save,
      statistics: {
        ...save.statistics,
        expeditionsStarted: save.statistics.expeditionsStarted + 1,
      },
    };
    persist(nextSave);
    setExpedition(createExpedition(nextSave, depth));
    setScreen("expedition");
  }

  function updateExpedition(next: ExpeditionState) {
    setExpedition(next);
    if (next.status !== "exploring") {
      const nextSave = finalizeExpedition(save, next);
      persist(nextSave);
      if (nextSave.routeKeys >= ROUTE_KEY_GOAL) {
        const computed = calcScore(nextSave);
        const totalUpgrades = [
          nextSave.base.equipment.weapon,
          nextSave.base.equipment.armor,
          nextSave.base.equipment.tool,
          ...nextSave.base.inventory.equipmentItems,
        ].reduce((sum, item) => sum + (item.upgrades?.length ?? 0), 0);
        const record: ScoreRecord = {
          score: computed.total,
          date: new Date().toISOString(),
          successRate: nextSave.statistics.expeditionsStarted > 0
            ? Math.round((nextSave.statistics.expeditionsReturned / nextSave.statistics.expeditionsStarted) * 100)
            : 0,
          enemiesDefeated: nextSave.statistics.enemiesDefeated,
          totalUpgrades,
          expeditionsStarted: nextSave.statistics.expeditionsStarted,
          expeditionsReturned: nextSave.statistics.expeditionsReturned,
          finalEquipment: {
            weapon: nextSave.base.equipment.weapon.name,
            armor: nextSave.base.equipment.armor.name,
            tool: nextSave.base.equipment.tool.name,
          },
        };
        setScores(addScore(record));
        setScreen("victory");
      } else {
        setScreen("result");
      }
    }
  }

  function upgradeFacility(id: FacilityId) {
    const current = save.base.facilities[id].level;
    if (current >= 3) return;

    const nextLevel = (current + 1) as 2 | 3;
    const definition = FACILITY_DEFINITIONS.find((facility) => facility.id === id);
    const cost = definition?.upgradeCosts[nextLevel] ?? {};
    if (!canAfford(save.base.resources, cost)) return;

    persist({
      ...save,
      base: {
        ...save.base,
        resources: subtractResources(save.base.resources, cost),
        facilities: {
          ...save.base.facilities,
          [id]: { level: nextLevel },
        },
      },
    });
  }

  function repair(slot: EquipmentSlot) {
    const item = save.base.equipment[slot];
    const cost = repairCost(item.condition, save.base.facilities.workshop.level >= 2);
    if (cost <= 0 || save.base.resources.scrap < cost) return;

    persist({
      ...save,
      base: {
        ...save.base,
        resources: { ...save.base.resources, scrap: save.base.resources.scrap - cost },
        equipment: {
          ...save.base.equipment,
          [slot]: { ...item, condition: "normal" as const },
        },
      },
    });
  }

  function equipItem(item: EquipmentItem) {
    const slot = item.kind;
    const current = save.base.equipment[slot];
    persist({
      ...save,
      base: {
        ...save.base,
        equipment: {
          ...save.base.equipment,
          [slot]: { ...item, condition: item.condition ?? "normal" },
        },
        inventory: {
          ...save.base.inventory,
          equipmentItems: [
            ...save.base.inventory.equipmentItems.filter((candidate) => candidate.id !== item.id),
            current,
          ].filter((candidate) => !isStarterEquipment(candidate)),
        },
      },
    });
  }

  function upgradeItem(item: EquipmentItem, kind: EquipmentUpgradeKind) {
    const cost = upgradeCost(item, kind);
    if (!canAfford(save.base.resources, cost)) return;
    const upgraded = applyUpgrade(item, kind);
    const isEquipped = (["weapon", "armor", "tool"] as const).some(
      (slot) => save.base.equipment[slot].id === item.id
    );
    persist({
      ...save,
      base: {
        ...save.base,
        resources: subtractResources(save.base.resources, cost),
        equipment: isEquipped
          ? { ...save.base.equipment, [item.kind]: upgraded }
          : save.base.equipment,
        inventory: {
          ...save.base.inventory,
          equipmentItems: isEquipped
            ? save.base.inventory.equipmentItems
            : save.base.inventory.equipmentItems.map((candidate) =>
                candidate.id === item.id ? upgraded : candidate
              ),
        },
      },
    });
    if (detailItem?.id === item.id) setDetailItem(upgraded);
  }

  function unequip(slot: EquipmentSlot) {
    const current = save.base.equipment[slot];
    if (isStarterEquipment(current)) return;

    const starter = createInitialEquipment()[slot];
    persist({
      ...save,
      base: {
        ...save.base,
        equipment: {
          ...save.base.equipment,
          [slot]: starter,
        },
        inventory: {
          ...save.base.inventory,
          equipmentItems: [...save.base.inventory.equipmentItems, current],
        },
      },
    });
  }

  function analyze(item: UnidentifiedItem) {
    const cost = analyzeCost(save.base.facilities.controlRoom.level);
    if (save.base.resources.dataCores < cost) return;
    if (item.rarityHint === "rare" && save.base.facilities.controlRoom.level < 3) return;

    const reward = analysisReward(item, save.base.facilities.controlRoom.level);
    const rewardText = reward.equipment
      ? `${reward.label}を解析。${equipmentSummary(reward.equipment)}を復元。`
      : `${reward.label}を解析。${formatCost(reward.resources)}を取得。`;
    setLastAnalysis(rewardText);
    persist({
      ...save,
      base: {
        ...save.base,
        resources: addResources(
          { ...save.base.resources, dataCores: save.base.resources.dataCores - cost },
          reward.resources
        ),
        inventory: {
          unidentifiedItems: save.base.inventory.unidentifiedItems.filter(
            (candidate) => candidate.id !== item.id
          ),
          equipmentItems: reward.equipment
            ? [...save.base.inventory.equipmentItems, reward.equipment]
            : save.base.inventory.equipmentItems,
        },
      },
      codex: {
        ...save.codex,
        analyzedItems: [...save.codex.analyzedItems, reward.equipment?.name ?? reward.label],
      },
    });
  }

  function resetSave() {
    clearSave();
    const fresh = createInitialSave();
    saveGame(fresh);
    setSave(fresh);
    setExpedition(null);
    setLastAnalysis(null);
    setSelectedDepth(1);
    setScreen("home");
  }

  if (screen === "scores") {
    return <ScoresView scores={scores} onBack={() => setScreen("home")} />;
  }

  if (screen === "victory") {
    return (
      <VictoryView
        save={save}
        onNewGame={resetSave}
        onViewScores={() => setScreen("scores")}
      />
    );
  }

  if (screen === "expedition" && expedition) {
    return <ExpeditionView expedition={expedition} onChange={updateExpedition} />;
  }

  if (screen === "result" && result) {
    return (
      <ResultView
        expedition={result}
        onHome={() => {
          setExpedition(null);
          setScreen("home");
        }}
        onRestart={startExpedition}
      />
    );
  }

  return (
    <main className="shell">
      <header className="top-bar">
        <div>
          <p className="eyebrow">MVP Prototype</p>
          <h1>{save.base.name}</h1>
        </div>
        <ResourceStrip resources={save.base.resources} />
        <button className="btn-scores" onClick={() => setScreen("scores")}>
          <Trophy size={13} />
          スコア
        </button>
        <button className="btn-reset" onClick={resetSave}>
          <RotateCcw size={13} />
          新規開始
        </button>
      </header>

      <section className="layout">
        <aside className="facility-list" aria-label="施設一覧">
          {FACILITY_DEFINITIONS.map((facility) => (
            <button
              className={`facility-button ${selectedFacility === facility.id ? "is-selected" : ""}`}
              key={facility.id}
              onClick={() => setSelectedFacility(facility.id)}
            >
              {facility.id === "medicalBay" && <HeartPulse size={18} />}
              {facility.id === "workshop" && <Hammer size={18} />}
              {facility.id === "controlRoom" && <Cpu size={18} />}
              <span>{facility.name}</span>
              <small>Lv {save.base.facilities[facility.id].level}</small>
            </button>
          ))}
        </aside>

        <FacilityPanel
          save={save}
          selectedFacility={selectedFacility}
          onAnalyze={analyze}
          onDetail={setDetailItem}
          onEquip={equipItem}
          onRepair={repair}
          onUnequip={unequip}
          onUpgrade={upgradeFacility}
          onUpgradeItem={upgradeItem}
          lastAnalysis={lastAnalysis}
        />
        {detailItem && <ItemDetailModal item={detailItem} onClose={() => setDetailItem(null)} />}

        <aside className="status-panel">
          <div className="panel-heading">
            <Activity size={20} />
            <h2>探索準備</h2>
          </div>
          <dl>
            <div>
              <dt>航路キー</dt>
              <dd className="route-key-progress">{save.routeKeys} / {ROUTE_KEY_GOAL}</dd>
            </div>
            <div>
              <dt>最大HP</dt>
              <dd>{save.base.facilities.medicalBay.level >= 2 ? 40 : 30}</dd>
            </div>
            <div>
              <dt>最大酸素</dt>
              <dd>{save.base.facilities.controlRoom.level >= 2 ? 120 : 100}</dd>
            </div>
            <div>
              <dt>帰還成功</dt>
              <dd>{save.statistics.expeditionsReturned}</dd>
            </div>
          </dl>
          <div className="depth-selector">
            <p className="depth-label">探索深度</p>
            {([1, 2, 3] as const).map((d) => {
              const unlocked = d === 1 || save.routeKeys >= DEPTH_UNLOCK[d as 2 | 3];
              const required = d !== 1 ? DEPTH_UNLOCK[d as 2 | 3] : 0;
              return (
                <button
                  key={d}
                  className={`depth-btn${selectedDepth === d ? " is-selected" : ""}${!unlocked ? " is-locked" : ""}`}
                  disabled={!unlocked}
                  onClick={() => setSelectedDepth(d)}
                >
                  {!unlocked && <Lock size={12} />}
                  深度 {d}
                  {!unlocked && <small>キー{required}本〜</small>}
                </button>
              );
            })}
          </div>
          <div className="action-row">
            <button onClick={startExpedition}>
              <Play size={16} />
              探索開始
            </button>
          </div>
        </aside>
      </section>
    </main>
  );
}

function calcScore(save: SaveData): {
  total: number;
  clear: number;
  returnRate: number;
  combat: number;
  upgrade: number;
  efficiency: number;
  depthBonus: number;
} {
  const { expeditionsStarted, expeditionsReturned, enemiesDefeated, totalDepthPoints } = save.statistics;
  const successRate = expeditionsStarted > 0
    ? expeditionsReturned / expeditionsStarted
    : 0;
  const totalUpgrades = [
    save.base.equipment.weapon,
    save.base.equipment.armor,
    save.base.equipment.tool,
    ...save.base.inventory.equipmentItems,
  ].reduce((sum, item) => sum + (item.upgrades?.length ?? 0), 0);

  const clear = 50_000;
  const returnRate = Math.round(successRate * 100) * 300;
  const combat = enemiesDefeated * 150;
  const upgrade = totalUpgrades * 500;
  const efficiency = Math.max(0, 10_000 - (expeditionsStarted - 7) * 1_000);
  const depthBonus = (totalDepthPoints ?? 0) * 2_000;
  const total = clear + returnRate + combat + upgrade + efficiency + depthBonus;
  return { total, clear, returnRate, combat, upgrade, efficiency, depthBonus };
}

function VictoryView({ save, onNewGame, onViewScores }: { save: SaveData; onNewGame: () => void; onViewScores: () => void }) {
  const { expeditionsStarted, expeditionsReturned, enemiesDefeated } = save.statistics;
  const successRate = expeditionsStarted > 0
    ? Math.round((expeditionsReturned / expeditionsStarted) * 100)
    : 0;
  const totalUpgrades = [
    save.base.equipment.weapon,
    save.base.equipment.armor,
    save.base.equipment.tool,
    ...save.base.inventory.equipmentItems,
  ].reduce((sum, item) => sum + (item.upgrades?.length ?? 0), 0);
  const score = calcScore(save);

  return (
    <main className="shell victory-shell">
      <header className="top-bar">
        <div>
          <p className="eyebrow">Mission Complete</p>
          <h1>脱出航路を開いた</h1>
        </div>
      </header>
      <section className="victory-body">
        <p className="victory-message">
          7本の航路キーを回収し、移民船団への帰還ルートを確立した。<br />
          2,847名の命がこのデータによって救われる。
        </p>

        <div className="score-display">
          <p className="score-label">FINAL SCORE</p>
          <p className="score-total">{score.total.toLocaleString()}</p>
        </div>

        <dl className="victory-stats">
          <div>
            <dt>帰還成功率</dt>
            <dd>{successRate}<small className="stat-unit">%</small> <small className="stat-sub">({expeditionsReturned}/{expeditionsStarted})</small></dd>
          </div>
          <div>
            <dt>撃破敵数</dt>
            <dd>{enemiesDefeated}</dd>
          </div>
          <div>
            <dt>装備強化数</dt>
            <dd>{totalUpgrades}</dd>
          </div>
          <div>
            <dt>探索回数</dt>
            <dd>{expeditionsStarted}</dd>
          </div>
        </dl>

        <dl className="score-breakdown">
          <div data-tooltip="7本の航路キーを回収してゲームをクリアした固定ボーナス。">
            <dt>クリアボーナス</dt><dd>+{score.clear.toLocaleString()}</dd>
          </div>
          <div data-tooltip={`帰還成功率(%) × 300。${successRate}% × 300 = ${score.returnRate.toLocaleString()}点。100%達成で最大30,000点。`}>
            <dt>帰還率ボーナス</dt><dd>+{score.returnRate.toLocaleString()}</dd>
          </div>
          <div data-tooltip={`撃破した敵1体につき150点。${enemiesDefeated}体 × 150 = ${score.combat.toLocaleString()}点。`}>
            <dt>撃破ボーナス</dt><dd>+{score.combat.toLocaleString()}</dd>
          </div>
          <div data-tooltip={`装備強化1回につき500点。${totalUpgrades}回 × 500 = ${score.upgrade.toLocaleString()}点。`}>
            <dt>強化ボーナス</dt><dd>+{score.upgrade.toLocaleString()}</dd>
          </div>
          <div data-tooltip={`最短7回で10,000点満点。探索が1回増えるごとに1,000点減少。${expeditionsStarted}回 → ${score.efficiency.toLocaleString()}点。`}>
            <dt>効率ボーナス</dt><dd>+{score.efficiency.toLocaleString()}</dd>
          </div>
          <div data-tooltip={`帰還成功した深度の合計 × 2,000点。深度3で潜るほど高得点。累計深度 ${save.statistics.totalDepthPoints ?? 0} × 2,000 = ${score.depthBonus.toLocaleString()}点。`}>
            <dt>深度ボーナス</dt><dd>+{score.depthBonus.toLocaleString()}</dd>
          </div>
        </dl>

        <div className="victory-final-equipment">
          <h3 className="victory-section-label">最終装備</h3>
          <div className="victory-equip-grid">
            {(["weapon", "armor", "tool"] as const).map((slot) => {
              const item = save.base.equipment[slot];
              return (
                <div className="victory-equip-card" key={slot}>
                  <div className="victory-equip-name">
                    {item.name}
                    {item.element && (
                      <span className={`element-tag element-${item.element}`}>{ELEMENT_LABELS[item.element]}</span>
                    )}
                  </div>
                  <div className="victory-equip-meta">
                    <span className={`rarity rarity-${item.rarity}`}>{rarityLabel(item.rarity)}</span>
                    {(item.upgrades?.length ?? 0) > 0 && (
                      <span className="victory-upgrade-count">+{item.upgrades!.length}</span>
                    )}
                  </div>
                  <p className="victory-equip-ability">{item.ability.label}</p>
                </div>
              );
            })}
          </div>
        </div>

        <div className="action-row">
          <button onClick={onViewScores}>
            <Trophy size={16} />
            スコア記録を見る
          </button>
          <button onClick={onNewGame}>
            <RotateCcw size={16} />
            新規ゲームを開始
          </button>
        </div>
      </section>
    </main>
  );
}

function FacilityPanel({
  lastAnalysis,
  onAnalyze,
  onDetail,
  onEquip,
  onRepair,
  onUnequip,
  onUpgrade,
  onUpgradeItem,
  save,
  selectedFacility,
}: {
  save: SaveData;
  selectedFacility: FacilityId;
  onUpgrade: (id: FacilityId) => void;
  onRepair: (slot: EquipmentSlot) => void;
  onEquip: (item: EquipmentItem) => void;
  onUnequip: (slot: EquipmentSlot) => void;
  onDetail: (item: EquipmentItem) => void;
  onAnalyze: (item: UnidentifiedItem) => void;
  onUpgradeItem: (item: EquipmentItem, kind: EquipmentUpgradeKind) => void;
  lastAnalysis: string | null;
}) {
  const definition = FACILITY_DEFINITIONS.find((facility) => facility.id === selectedFacility)!;
  const level = save.base.facilities[selectedFacility].level;
  const nextLevel = level < 3 ? ((level + 1) as 2 | 3) : null;
  const cost = nextLevel ? definition.upgradeCosts[nextLevel] ?? {} : null;

  return (
    <section className="panel">
      <div className="panel-heading">
        <h2>{definition.name}</h2>
        <span className="level-pill">Lv {level}</span>
      </div>
      <p>{definition.description}</p>
      <dl>
        <div>
          <dt>現在効果</dt>
          <dd>{definition.effects[level]}</dd>
        </div>
        <div>
          <dt>次Lv</dt>
          <dd>{nextLevel ? definition.effects[nextLevel] : "最大レベル"}</dd>
        </div>
        <div>
          <dt>強化コスト</dt>
          <dd>{cost ? formatCost(cost) : "なし"}</dd>
        </div>
      </dl>
      <div className="action-row">
        <button disabled={!cost || !canAfford(save.base.resources, cost)} onClick={() => onUpgrade(selectedFacility)}>
          強化する
        </button>
      </div>

      {selectedFacility === "workshop" && (
        <div className="sub-panel">
          <h3>現在装備</h3>
          {(["weapon", "armor", "tool"] as const).map((slot) => {
            const item = save.base.equipment[slot];
            const costValue = repairCost(item.condition, save.base.facilities.workshop.level >= 2);
            return (
              <div className="equipment-row" key={slot}>
                <div>
                  <strong>{item.name}</strong>
                  <span className={`rarity rarity-${item.rarity}`}>{rarityLabel(item.rarity)}</span>
                  <p>{equipmentSummary(item)}</p>
                </div>
                <span className={`condition condition-${item.condition}`}>{conditionLabel(item.condition)}</span>
                <button disabled={costValue <= 0 || save.base.resources.scrap < costValue} onClick={() => onRepair(slot)}>
                  <Wrench size={14} /> 修理 {costValue || "不要"}
                </button>
                <button disabled={isStarterEquipment(item)} onClick={() => onUnequip(slot)}>外す</button>
                <button className="detail-icon-btn" title="アイテム詳細" onClick={() => onDetail(item)}>
                  <Info size={14} />
                </button>
              </div>
            );
          })}

          <h3>保管装備</h3>
          {save.base.inventory.equipmentItems.length === 0 ? (
            <p>保管装備はない。破損設計図を解析すると装備品が復元される。</p>
          ) : (
            save.base.inventory.equipmentItems.map((item) => (
              <div className="equipment-row" key={item.id}>
                <div>
                  <strong>{item.name}</strong>
                  <span className={`rarity rarity-${item.rarity}`}>{rarityLabel(item.rarity)}</span>
                  <p>{equipmentSummary(item)}</p>
                </div>
                <span>{slotLabel(item.kind)}</span>
                <button onClick={() => onEquip(item)}>装備</button>
                <button className="detail-icon-btn" title="アイテム詳細" onClick={() => onDetail(item)}>
                  <Info size={14} />
                </button>
              </div>
            ))
          )}

          {level >= 2 && (
            <>
              <h3>装備強化 <span className="upgrade-unlock-badge">{level >= 3 ? "Rare・Unique対応" : "Uncommon対応"}</span></h3>
              <p className="upgrade-description">スクラップ消費で性能を底上げする。スロット数はレアリティで決まり、満杯になると強化不可。{level < 3 && "Lv3でRare・Unique装備も強化可能。"}</p>
              {[
                ...(["weapon", "armor", "tool"] as const).map((slot) => save.base.equipment[slot]),
                ...save.base.inventory.equipmentItems,
              ].filter((item) => {
                if (level >= 3) return maxUpgradeSlots(item.rarity) > 0;
                return item.rarity === "uncommon";
              }).map((item) => {
                const slots = maxUpgradeSlots(item.rarity);
                const used = item.upgrades?.length ?? 0;
                const full = used >= slots;
                const statCost = upgradeCost(item, "stat");
                const abilityCost = upgradeCost(item, "ability");
                return (
                  <div className="upgrade-row" key={item.id}>
                    <div className="upgrade-row-name">
                      <strong>{item.name}</strong>
                      <span className={`rarity rarity-${item.rarity}`}>{rarityLabel(item.rarity)}</span>
                      <span className={`upgrade-slots${full ? " upgrade-slots-full" : ""}`}>
                        {"■".repeat(used)}{"□".repeat(slots - used)} {used}/{slots}
                      </span>
                    </div>
                    <div className="upgrade-row-actions">
                      <button
                        disabled={full || !canAfford(save.base.resources, statCost)}
                        onClick={() => onUpgradeItem(item, "stat")}
                        data-tooltip={upgradeStatTooltip(item)}
                      >
                        性能強化 <small>{formatCost(statCost)}</small>
                      </button>
                      <button
                        disabled={full || !canAfford(save.base.resources, abilityCost)}
                        onClick={() => onUpgradeItem(item, "ability")}
                        data-tooltip={upgradeAbilityTooltip(item)}
                      >
                        能力増幅 <small>{formatCost(abilityCost)}</small>
                      </button>
                    </div>
                  </div>
                );
              })}
              {[
                ...(["weapon", "armor", "tool"] as const).map((slot) => save.base.equipment[slot]),
                ...save.base.inventory.equipmentItems,
              ].filter((item) => level >= 3 ? maxUpgradeSlots(item.rarity) > 0 : item.rarity === "uncommon").length === 0 && (
                <p>強化可能な装備がない。{level >= 3 ? "設計図を解析してアンコモン以上の装備を入手しよう。" : "設計図を解析してアンコモン装備を入手しよう。"}</p>
              )}
            </>
          )}
        </div>
      )}

      {selectedFacility === "controlRoom" && (
        <div className="sub-panel">
          <h3>未解析アイテム</h3>
          {lastAnalysis && <p className="analysis-result">{lastAnalysis}</p>}
          {save.codex.analyzedItems.length > 0 && (
            <p className="analysis-history">
              解析済み: {save.codex.analyzedItems.slice(-3).join(" / ")}
            </p>
          )}
          {save.base.inventory.unidentifiedItems.length === 0 ? (
            <p>未解析アイテムはない。</p>
          ) : (
            save.base.inventory.unidentifiedItems.map((item) => (
              <div className="list-row" key={item.id}>
                <span>{itemLabel(item)}</span>
                <span>{item.rarityHint.toUpperCase()} / {item.sourceZone}</span>
                <button
                  disabled={save.base.resources.dataCores < analyzeCost(level) || (item.rarityHint === "rare" && level < 3)}
                  onClick={() => onAnalyze(item)}
                  data-tooltip={analyzeTooltip(item, level)}
                >
                  解析 {analyzeCost(level)}
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {selectedFacility === "controlRoom" && (
        <div className="sub-panel">
          <h3>発見ログ ({save.codex.discoveredLogs.length}件)</h3>
          {save.codex.discoveredLogs.length === 0 ? (
            <p>回収済みログはない。端末を調査すると船内記録を復元できる。</p>
          ) : (
            save.codex.discoveredLogs.map((id) => {
              const log = logDisplayContent(id);
              return (
                <div className={`codex-log-entry${log.mission ? " codex-log-mission" : ""}`} key={id}>
                  <p className="codex-log-title">{log.title}</p>
                  <p className="codex-log-body">{log.body}</p>
                </div>
              );
            })
          )}
        </div>
      )}

      {selectedFacility === "medicalBay" && (
        <div className="sub-panel">
          <h3>医療支援</h3>
          <p>帰還後は自動で全回復する。Lv3では探索開始時の医療ナノパックが増える。</p>
        </div>
      )}
    </section>
  );
}

function ResultView({
  expedition,
  onHome,
  onRestart,
}: {
  expedition: ExpeditionState;
  onHome: () => void;
  onRestart: () => void;
}) {
  const success = expedition.status === "returned";

  return (
    <main className="shell">
      <header className="top-bar">
        <div>
          <p className="eyebrow">Expedition Result</p>
          <h1>{success ? "帰還成功" : "探索失敗"}</h1>
        </div>
        <div className="resource-strip">
          <span>Turn {expedition.turn}</span>
          <span>HP {expedition.player.hp}/{expedition.player.maxHp}</span>
          <span>O2 {expedition.player.oxygen}/{expedition.player.maxOxygen}</span>
        </div>
      </header>
      <section className="result-grid">
        <section className="panel">
          <h2>{success ? "保存された成果" : "失われた成果"}</h2>
          <ResourceSummary resources={expedition.carried.resources} />
          <dl>
            <div>
              <dt>未解析アイテム</dt>
              <dd>{expedition.carried.unidentifiedItems.length}</dd>
            </div>
            <div>
              <dt>発見ログ</dt>
              <dd>{expedition.carried.logs.length}</dd>
            </div>
            <div>
              <dt>撃破敵数</dt>
              <dd>{expedition.defeatedEnemies}</dd>
            </div>
            <div>
              <dt>航路キー</dt>
              <dd>{expedition.objectiveComplete ? (success ? "回収・持帰り" : "回収失敗（遺失）") : "未回収"}</dd>
            </div>
          </dl>
          <div className="action-row">
            <button onClick={onHome}>ホームへ戻る</button>
            <button onClick={onRestart}>もう一度探索</button>
          </div>
        </section>
        <section className="log-panel result-log">
          {expedition.log.map((entry) => (
            <p className={`log-entry log-${entry.tone}`} key={`${entry.turn}-${entry.message}`}>
              [{entry.turn}] {entry.message}
            </p>
          ))}
        </section>
      </section>
    </main>
  );
}

function ScoresView({ scores, onBack }: { scores: ScoreRecord[]; onBack: () => void }) {
  return (
    <main className="shell">
      <header className="top-bar">
        <div>
          <p className="eyebrow">Records</p>
          <h1>スコア記録</h1>
        </div>
        <button className="btn-reset" onClick={onBack}>戻る</button>
      </header>
      <section className="scores-body">
        {scores.length === 0 ? (
          <p className="scores-empty">記録なし。ゲームをクリアするとスコアが登録される。</p>
        ) : (
          <table className="scores-table">
            <thead>
              <tr>
                <th>#</th>
                <th>スコア</th>
                <th>帰還率</th>
                <th>撃破数</th>
                <th>強化数</th>
                <th>探索数</th>
                <th>最終武器</th>
                <th>日時</th>
              </tr>
            </thead>
            <tbody>
              {scores.map((record, i) => (
                <tr key={i} className={i === 0 ? "score-rank-gold" : i === 1 ? "score-rank-silver" : i === 2 ? "score-rank-bronze" : ""}>
                  <td className="score-rank">{i + 1}</td>
                  <td className="score-value">{record.score.toLocaleString()}</td>
                  <td>{record.successRate}%</td>
                  <td>{record.enemiesDefeated}</td>
                  <td>{record.totalUpgrades}</td>
                  <td>{record.expeditionsStarted}</td>
                  <td className="score-weapon">{record.finalEquipment.weapon}</td>
                  <td className="score-date">{new Date(record.date).toLocaleDateString("ja-JP")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}

function finalizeExpedition(save: SaveData, expedition: ExpeditionState): SaveData {
  const returned = expedition.status === "returned";
  const earnedKey = returned && expedition.objectiveComplete;
  const recoveredOnFailure = save.base.facilities.controlRoom.level >= 3
    ? Math.floor(expedition.carried.resources.scrap * 0.25)
    : 0;
  const initialMedPacks = save.base.facilities.medicalBay.level >= 3 ? 2 : 1;
  const initialOxygenCartridges = 1;
  const keyBonus: Partial<Resources> = earnedKey
    ? expedition.depth === 3 ? { scrap: 60, dataCores: 4, energyCells: 2 }
    : expedition.depth === 2 ? { scrap: 40, dataCores: 3, energyCells: 1 }
    : { scrap: 25, dataCores: 2 }
    : {};
  const returnedResources: Resources = {
    ...addResources(expedition.carried.resources, keyBonus),
    medPacks: Math.max(0, expedition.carried.resources.medPacks - initialMedPacks),
    oxygenCartridges: Math.max(0, expedition.carried.resources.oxygenCartridges - initialOxygenCartridges),
  };
  const resources = returned
    ? addResources(save.base.resources, returnedResources)
    : addResources(save.base.resources, { scrap: recoveredOnFailure });

  return {
    ...save,
    routeKeys: save.routeKeys + (earnedKey ? 1 : 0),
    base: {
      ...save.base,
      resources,
      equipment: expedition.equipment,
      inventory: {
        ...save.base.inventory,
        unidentifiedItems: returned
          ? [...save.base.inventory.unidentifiedItems, ...expedition.carried.unidentifiedItems]
          : save.base.inventory.unidentifiedItems,
      },
    },
    codex: {
      ...save.codex,
      discoveredLogs: returned
        ? Array.from(new Set([...save.codex.discoveredLogs, ...expedition.carried.logs]))
        : save.codex.discoveredLogs,
    },
    statistics: {
      ...save.statistics,
      expeditionsReturned: save.statistics.expeditionsReturned + (returned ? 1 : 0),
      expeditionsFailed: save.statistics.expeditionsFailed + (returned ? 0 : 1),
      enemiesDefeated: save.statistics.enemiesDefeated + expedition.defeatedEnemies,
      totalScrapRecovered: save.statistics.totalScrapRecovered + (returned ? expedition.carried.resources.scrap : recoveredOnFailure),
      totalDepthPoints: save.statistics.totalDepthPoints + (returned ? expedition.depth : 0),
    },
  };
}

function ResourceStrip({ resources }: { resources: Resources }) {
  return (
    <div className="resource-strip" aria-label="拠点資源">
      <span>Scrap {resources.scrap}</span>
      <span>Data {resources.dataCores}</span>
      <span>Cells {resources.energyCells}</span>
      <span>Med {resources.medPacks}</span>
      <span>O2 {resources.oxygenCartridges}</span>
    </div>
  );
}

function ResourceSummary({ resources }: { resources: Resources }) {
  return (
    <dl>
      {(Object.keys(RESOURCE_LABELS) as Array<keyof Resources>).map((key) => (
        <div key={key}>
          <dt>{RESOURCE_LABELS[key]}</dt>
          <dd>{resources[key]}</dd>
        </div>
      ))}
    </dl>
  );
}

function canAfford(resources: Resources, cost: Partial<Resources>): boolean {
  return (Object.keys(cost) as Array<keyof Resources>).every(
    (key) => resources[key] >= (cost[key] ?? 0)
  );
}

function subtractResources(resources: Resources, cost: Partial<Resources>): Resources {
  return addResources(resources, Object.fromEntries(
    (Object.keys(cost) as Array<keyof Resources>).map((key) => [key, -(cost[key] ?? 0)])
  ) as Partial<Resources>);
}

function addResources(resources: Resources, patch: Partial<Resources>): Resources {
  return {
    scrap: Math.max(0, resources.scrap + (patch.scrap ?? 0)),
    dataCores: Math.max(0, resources.dataCores + (patch.dataCores ?? 0)),
    energyCells: Math.max(0, resources.energyCells + (patch.energyCells ?? 0)),
    medPacks: Math.max(0, resources.medPacks + (patch.medPacks ?? 0)),
    oxygenCartridges: Math.max(0, resources.oxygenCartridges + (patch.oxygenCartridges ?? 0)),
  };
}

function repairCost(condition: EquipmentCondition, discounted: boolean): number {
  const base = condition === "damaged" ? 10 : condition === "broken" ? 25 : 0;
  return discounted ? Math.floor(base * 0.75) : base;
}

function upgradeStatTooltip(item: EquipmentItem): string {
  if (item.kind === "weapon") {
    const cur = item.stats.attack ?? 0;
    return `攻撃力が +2 される。（現在 ${cur} → ${cur + 2}）`;
  }
  if (item.kind === "armor") {
    const cur = item.stats.armor ?? 0;
    return `防御値が +1 される。（現在 ${cur} → ${cur + 1}）`;
  }
  const cur = item.stats.scanBonus ?? 0;
  return `解析値が +1 される。（現在 ${cur} → ${cur + 1}）`;
}

function upgradeAbilityTooltip(item: EquipmentItem): string {
  const fixedKinds: EquipmentAbilityKind[] = ["scan_reroll", "overclock", "dodge_module"];
  if (fixedKinds.includes(item.ability.kind)) {
    return `「${item.ability.label}」は値に依存しない固定効果のアビリティ。スロット消費のみ。`;
  }
  return `「${item.ability.label}」の効果値が +2 される。（現在 ${item.ability.value} → ${item.ability.value + 2}）`;
}

function maxUpgradeSlots(rarity: EquipmentRarity): number {
  return { common: 0, uncommon: 1, rare: 2, unique: 3 }[rarity];
}

function upgradeCost(item: EquipmentItem, kind: EquipmentUpgradeKind): Partial<Resources> {
  if (kind === "ability") return { scrap: 10, dataCores: 1 };
  const tier = item.upgrades?.length ?? 0;
  const base = [15, 25, 40][tier] ?? 40;
  return { scrap: base };
}

function applyUpgrade(item: EquipmentItem, kind: EquipmentUpgradeKind): EquipmentItem {
  const upgrades = [...(item.upgrades ?? []), kind];
  const baseName = item.name.replace(/ \+\d+$/, "");
  const name = `${baseName} +${upgrades.length}`;
  if (kind === "stat") {
    const stats =
      item.kind === "weapon"
        ? { ...item.stats, attack: (item.stats.attack ?? 0) + 2 }
        : item.kind === "armor"
          ? { ...item.stats, armor: (item.stats.armor ?? 0) + 1 }
          : { ...item.stats, scanBonus: (item.stats.scanBonus ?? 0) + 1 };
    return { ...item, name, stats, upgrades };
  }
  return { ...item, name, ability: { ...item.ability, value: item.ability.value + 2 }, upgrades };
}

function analyzeCost(level: 1 | 2 | 3): number {
  return level >= 2 ? 1 : 2;
}

function analyzeTooltip(item: UnidentifiedItem, level: 1 | 2 | 3): string {
  if (item.type === "encrypted_data") {
    if (level === 1) return `コア${analyzeCost(level)}消費 → コア1＋セル1取得`;
    if (level === 3) return `コア${analyzeCost(level)}消費 → コア2＋セル1取得`;
    return `コア${analyzeCost(level)}消費 → コア2取得（純増）`;
  }
  if (item.type === "damaged_blueprint") return `コア${analyzeCost(level)}消費 → 装備品を復元`;
  if (item.rarityHint === "rare") return `コア${analyzeCost(level)}消費 → スクラップ30＋セル1取得`;
  return `コア${analyzeCost(level)}消費 → スクラップ15取得`;
}

function analysisReward(item: UnidentifiedItem, level: 1 | 2 | 3): AnalysisResult {
  if (item.type === "damaged_blueprint") {
    return {
      label: "破損設計図",
      resources: {},
      equipment: generateEquipment(item.rarityHint),
    };
  }
  if (item.type === "encrypted_data") {
    if (level === 1) return { label: "暗号化データ", resources: { dataCores: 1, energyCells: 1 } };
    if (level === 3) return { label: "暗号化データ", resources: { dataCores: 2, energyCells: 1 } };
    return { label: "暗号化データ", resources: { dataCores: 2 } };
  }
  return {
    label: item.rarityHint === "rare" ? "未知の希少遺物" : "未解析遺物",
    resources: { scrap: item.rarityHint === "rare" ? 30 : 15, energyCells: item.rarityHint === "rare" ? 1 : 0 },
  };
}

function generateEquipment(hint: UnidentifiedItem["rarityHint"]): EquipmentItem {
  const kind = pick(["weapon", "armor", "tool"] as const);
  const rarity: EquipmentRarity = hint === "rare" ? pick(["rare", "unique"] as const) : hint;
  const power = rarity === "unique" ? 3 : rarity === "rare" ? 2 : rarity === "uncommon" ? 1 : 0;
  const ability = randomAbility(kind, power);
  const name = `${rarityPrefix(rarity)} ${equipmentBaseName(kind)}`;
  const elementChance = rarity === "unique" ? 0.9 : rarity === "rare" ? 0.75 : 0.5;
  const element: ElementType | undefined = kind === "weapon" && rarity !== "common" && Math.random() < elementChance
    ? pick(["electric", "heat", "impact", "acid"] as const)
    : undefined;

  return {
    id: `eq-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    kind,
    condition: "normal",
    rarity,
    stats:
      kind === "weapon"
        ? { attack: 6 + power }
        : kind === "armor"
          ? { armor: 1 + Math.floor(power / 2) }
          : { scanBonus: power },
    ability,
    element,
  };
}

function randomAbility(kind: EquipmentItem["kind"], power: number): EquipmentAbility {
  const value = Math.max(1, power + 1);
  const pool: EquipmentAbility[] = kind === "weapon"
    ? [
        { kind: "damage_boost" as const, label: `粒子加速 +${value}`, value },
        { kind: "first_strike" as const, label: `初撃増幅 +${value * 2}`, value: value * 2 },
        { kind: "low_oxygen_damage" as const, label: `低酸素火力 +${value * 2}`, value: value * 2 },
        { kind: "salvage_bonus" as const, label: `解体効率 +${value}`, value },
        { kind: "overclock" as const, label: "初撃過負荷 ×1.5", value: 1 },
      ]
    : kind === "armor"
      ? [
          { kind: "armor_plating" as const, label: `複合装甲 +${value}`, value },
          { kind: "low_hp_guard" as const, label: `瀕死防御 +${value * 2}`, value: value * 2 },
          { kind: "oxygen_saver" as const, label: `気密循環 +${value}`, value },
          { kind: "dodge_module" as const, label: "回避モジュール", value: 1 },
        ]
      : [
          { kind: "scanner_focus" as const, label: `解析焦点 +${value}`, value },
          { kind: "scan_reroll" as const, label: "調査再試行", value: 1 },
          { kind: "med_efficiency" as const, label: `投与最適化 +${value * 3}`, value: value * 3 },
          { kind: "salvage_bonus" as const, label: `素材検出 +${value}`, value },
        ];
  return pick(pool);
}

function equipmentBaseName(kind: EquipmentItem["kind"]): string {
  return pick(kind === "weapon"
    ? ["プラズマカッター", "コイルピストル", "振動ブレード"]
    : kind === "armor"
      ? ["強化探索スーツ", "耐圧ハーネス", "複合装甲ベスト"]
      : ["深度スキャナー", "医療インジェクタ", "資源検出器"]);
}

function rarityPrefix(rarity: EquipmentRarity): string {
  return {
    common: "標準型",
    uncommon: "改修型",
    rare: "試作型",
    unique: "特異型",
  }[rarity];
}

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function formatCost(cost: Partial<Resources>): string {
  const parts = (Object.keys(cost) as Array<keyof Resources>)
    .filter((key) => (cost[key] ?? 0) > 0)
    .map((key) => `${RESOURCE_LABELS[key]} ${cost[key]}`);
  return parts.length ? parts.join(" / ") : "なし";
}

function conditionLabel(condition: EquipmentCondition): string {
  return condition === "normal" ? "NORMAL" : condition === "damaged" ? "DAMAGED" : "BROKEN";
}

function rarityLabel(rarity: EquipmentRarity): string {
  return rarity.toUpperCase();
}

function slotLabel(kind: EquipmentItem["kind"]): string {
  return kind === "weapon" ? "武器" : kind === "armor" ? "防具" : "ツール";
}

function equipmentSummary(item: EquipmentItem): string {
  const stat = item.kind === "weapon"
    ? `攻撃 ${item.stats.attack ?? 0}`
    : item.kind === "armor"
      ? `防御 ${item.stats.armor ?? 0}`
      : `解析 ${item.stats.scanBonus ?? 0}`;
  const elementStr = item.element ? ` [${ELEMENT_LABELS[item.element]}]` : "";
  return `${slotLabel(item.kind)} / ${stat}${elementStr} / ${item.ability.label}`;
}

function isStarterEquipment(item: EquipmentItem): boolean {
  return ["pulse_pistol", "exploration_suit", "basic_scanner"].includes(item.id);
}

function itemLabel(item: UnidentifiedItem): string {
  switch (item.type) {
    case "artifact":
      return "未解析遺物";
    case "encrypted_data":
      return "暗号化データ";
    case "damaged_blueprint":
      return "破損設計図";
  }
}

const TERMINAL_LOGS = [
  {
    title: "乗組員記録 — 第47日",
    body: "酸素循環に予想外の過負荷が発生。技術班は原因を特定できていない。第3居住区への退避を開始した。作業ロボットが誤動作し始め、接近禁止区域を自ら設定している。",
  },
  {
    title: "保安ログ — 第52日",
    body: "保安ドローン全機が制御信号を喪失、自律モードへ移行を確認。敵対判定基準が再設定されたようだ。乗員への接触は控えるよう警告する。",
  },
  {
    title: "医療記録 — 第58日",
    body: "未知の生体反応が第7区画で検出された。乗員の症状とも合致しない。船内生物の変異か。医療区画を封鎖する。",
  },
  {
    title: "エンジニア日誌 — 第63日",
    body: "航路キーを深部区画へ移送した。誰かが奪おうとしている。あの座標は次の入植先の唯一の記録だ。絶対に渡せない。",
  },
  {
    title: "船長命令 — 第71日",
    body: "全乗員への最後の通達。帰還ポッドは切り離した。残存者は各自で生存を図れ。この船は入植先の軌道に乗り続ける。",
  },
  {
    title: "乗組員記録 — 第78日",
    body: "電力が7%を下回った。端末を起動する最後のエネルギーでこれを書く。もし誰かがここに来たなら、深部に航路キーがある。持ち帰ってくれ。移民船団が待っている。",
  },
  {
    title: "技術記録 — 第39日",
    body: "接続区画の気圧に微細な異常。亀裂がいくつかある。修理パーツが不足している。次の補給まで持つかどうか。",
  },
  {
    title: "個人記録",
    body: "家族への送信は届いているだろうか。通信システムが落ちて3週間が経つ。窓の外に星が見える。あの中のどこかに、みんなが待つ新しい土地がある。",
  },
  {
    title: "研究記録 — 変異観察",
    body: "変異生物のサンプルを採取した。彼らは船の酸素システムに依存して生きているようだ。壁の亀裂から浸透した何かが変化を引き起こしたのかもしれない。",
  },
  {
    title: "自動記録システム",
    body: "緊急電源切替から264時間が経過。乗員生命反応：ゼロ。環境システム：部分稼働。本記録は証拠保全のため自動継続する。",
  },
] as const;

const MISSION_LOG = {
  title: "航路キー — 最高機密",
  body: "入植先惑星の精密座標、燃料消費計算、帰還ルートを記録した最終データ。移民船団2,847名の命がこのデータにかかっている。",
} as const;

function terminalLogContent(id: string): { title: string; body: string } {
  let hash = 5381;
  for (let i = 0; i < id.length; i++) {
    hash = ((hash << 5) + hash + id.charCodeAt(i)) | 0;
  }
  return TERMINAL_LOGS[Math.abs(hash) % TERMINAL_LOGS.length];
}

function isMissionLog(id: string): boolean {
  return id.startsWith("mission-");
}

function logDisplayContent(id: string): { title: string; body: string; mission: boolean } {
  if (isMissionLog(id)) return { ...MISSION_LOG, mission: true };
  return { ...terminalLogContent(id), mission: false };
}

const ABILITY_DESCRIPTIONS: Record<EquipmentAbilityKind, (value: number) => string> = {
  damage_boost:       (v) => `攻撃時のダメージに +${v} 加算される。武器が破損していると無効。`,
  first_strike:       (v) => `戦闘開始後、最初の攻撃のみダメージに +${v} 加算される。2撃目以降は通常値に戻る。`,
  low_oxygen_damage:  (v) => `酸素残量が 30 以下のとき、攻撃ダメージに +${v} 加算される。追い詰められるほど火力が上がる。`,
  salvage_bonus:      (v) => `敵の撃破やコンテナ開封で得られるスクラップに +${v} 加算される。`,
  armor_plating:      (v) => `被ダメージを軽減する防御値に +${v} 加算される。防具が破損していると逆にペナルティが発生する。`,
  low_hp_guard:       (v) => `HP が 10 以下のとき、防御値に +${v} 加算される。瀕死状態でのみ発動する緊急防御。`,
  oxygen_saver:       (v) => `行動ごとの酸素消費量を ${v} 軽減する。酸素の持ちが大幅に伸びる。`,
  scanner_focus:      (v) => `調査時のスキャン失敗率を ${v * 5}% 軽減する。ツールが損傷しているときも安定してスキャンできる。`,
  scan_reroll:        (_) => `スキャンが失敗したとき、65% の確率で自動的に再試行できる。スキャナーが損傷していても一定の成功が期待できる。`,
  med_efficiency:     (v) => `医療ナノパック使用時の回復量に +${v} 加算される。消耗品の効果を最大化できる。`,
  overclock:          (_) => `戦闘で最初に放つ攻撃のダメージが ×1.5 になる。2撃目以降は通常値に戻る。弱点属性とも重複する。`,
  dodge_module:       (_) => `1回の戦闘につき、最初に受けるダメージを1回だけ完全に無効化する。逃走失敗や移動接触でも発動する。`,
};

const STAT_DESCRIPTIONS: Record<"weapon" | "armor" | "tool", string> = {
  weapon: "攻撃時の基礎ダメージ値。状態が「損傷」だと -2、「破損」だと 0 になる。",
  armor:  "被ダメージの軽減値。状態が「損傷」だと -1、「破損」だと逆にダメージが増加する。",
  tool:   "スキャン性能の基準値。実際の効果はアビリティが決定する。",
};

function ItemDetailModal({ item, onClose }: { item: EquipmentItem; onClose: () => void }) {
  const statValue = item.kind === "weapon"
    ? item.stats.attack ?? 0
    : item.kind === "armor"
      ? item.stats.armor ?? 0
      : item.stats.scanBonus ?? 0;
  const statLabel = item.kind === "weapon" ? "攻撃" : item.kind === "armor" ? "防御" : "解析";

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <strong className="modal-item-name">{item.name}</strong>
            <span className={`rarity rarity-${item.rarity}`}>{rarityLabel(item.rarity)}</span>
          </div>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>

        <dl className="modal-meta">
          <div>
            <dt>スロット</dt>
            <dd>{slotLabel(item.kind)}</dd>
          </div>
          <div>
            <dt>状態</dt>
            <dd className={`condition condition-${item.condition}`}>{conditionLabel(item.condition)}</dd>
          </div>
        </dl>

        <div className="detail-section">
          <h3 className="detail-heading">基本性能</h3>
          <div className="detail-block">
            <p className="detail-block-title">{statLabel} {statValue}</p>
            <p className="detail-block-body">{STAT_DESCRIPTIONS[item.kind]}</p>
          </div>
        </div>

        <div className="detail-section">
          <h3 className="detail-heading">アビリティ</h3>
          <div className="detail-block">
            <p className="detail-block-title">{item.ability.label}</p>
            <p className="detail-block-body">{ABILITY_DESCRIPTIONS[item.ability.kind](item.ability.value)}</p>
          </div>
        </div>

        {item.element && (
          <div className="detail-section">
            <h3 className="detail-heading">武器属性</h3>
            <div className="detail-block">
              <p className={`detail-block-title element-label element-${item.element}`}>{ELEMENT_LABELS[item.element]}</p>
              <p className="detail-block-body">弱点の敵に対してダメージが 1.5 倍になる。スキャンで敵の弱点を確認できる。</p>
            </div>
          </div>
        )}
        {(item.upgrades?.length ?? 0) > 0 && (
          <div className="detail-section">
            <h3 className="detail-heading">強化履歴</h3>
            <div className="detail-block">
              <p className="detail-block-body">
                {item.upgrades!.map((u, i) => (
                  <span className="upgrade-history-tag" key={i}>{u === "stat" ? "性能強化" : "能力増幅"}</span>
                ))}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}




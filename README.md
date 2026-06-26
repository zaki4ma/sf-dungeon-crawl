# SF Dungeon Crawl MVP

SF世界観のWizardry風ローグライト・ダンジョンクロウルMVP作業ディレクトリ。

仕様書:

- `../docs/sf_dungeon_crawl.md`

## 方針

- PCブラウザ向け
- Vite + React + TypeScript
- 一人称グリッド探索の疑似3D
- ターン制
- 敵遭遇時のコマンドバトル
- 主人公1人
- キャラクターレベルなし
- 拠点強化中心
- 酸素を探索中の主リソースにする

## アセット

- `public/assets/dungeon-corridor.png`: 画像生成で作成した一人称通路背景

## 起動

```bash
npm install
npm run dev
```

## 実装順

1. ホーム画面と探索画面の切り替え
2. ゲーム状態とセーブデータ
3. マップ生成
4. 一人称ビュー、前進、後退、左右旋回、酸素消費
5. 敵遭遇とコマンドバトル
6. 調査、アイテム、罠
7. 帰還と失敗処理
8. 拠点施設、修理、解析

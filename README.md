# RPGM Deck Bridge（Steam Deck Decky Loader 外掛）

專為 **Steam Deck 主機模式** 設計的 **RPG Maker MV / MZ** 自動注入與原生側邊欄控制外掛。

## 為什麼採用「零 UI 橋接 + Decky 右側欄」架構？
- **不遮擋遊戲畫面**：注入到遊戲的 `DeckyRPGMBridge.js` 只有約 200 行，**完全不會在遊戲裡畫任何醜醜的覆蓋視窗**。
- **100% 原生手把操作**：所有控制項都在 Steam Deck 右側 `...` 側邊欄（使用 `@decky/ui` 原生元件），十字鍵、搖桿、A 鍵與觸控都能順暢操作。
- **不靠記憶體掃描**：直接讀寫 RPG Maker 內部的 `$gameParty`、`$gamePlayer`、`$gameSwitches`、`$gameVariables`，完全避開 V8 `×2` / `Double` 搜不到的問題。
- **安全可還原**：注入前自動備份 `plugins.js` 為 `plugins.js.decky_bak`，隨時一鍵還原。

## 專案結構
```text
decky-rpgm-injector/
├── plugin.json                              # Decky 外掛資訊
├── package.json                             # 前端依賴與建置腳本
├── rollup.config.js                         # Rollup 打包設定
├── tsconfig.json                            # TypeScript 設定
├── main.py                                  # Python 後端（掃描、注入、本機 HTTP 代理）
├── py_modules/
│   └── rpgm_bridge/
│       └── DeckyRPGMBridge.js               # 注入至遊戲內的零 UI 本機橋接腳本 (127.0.0.1:45910)
└── src/
    └── index.tsx                            # Decky 右側原生側邊欄 React UI
```

## 建置與安裝到 Steam Deck

### 1. 建置前端（在電腦或 Steam Deck 桌面模式）
需要安裝 Node.js（建議 v18+）與 pnpm（或 npm）：
```bash
pnpm install
pnpm run build
```
建置完成後會產生 `dist/index.js`。

### 2. 打包成 Decky 外掛 ZIP
將以下檔案／資料夾放進一個名為 `decky-rpgm-bridge` 的資料夾內，壓縮成 `decky-rpgm-bridge.zip`：
- `plugin.json`
- `package.json`
- `main.py`
- `dist/`（裡面有 `index.js`）
- `py_modules/`（裡面有 `rpgm_bridge/DeckyRPGMBridge.js`）

### 3. 在 Steam Deck 安裝
1. 開啟 Decky Loader → **設定（Settings）** → 開啟 **開發者模式（Developer Mode）**。
2. 切到 **Developer** 分頁 → 選擇 **Install Plugin from Zip**，選取剛剛打包好的 `decky-rpgm-bridge.zip`。

## 使用方式
1. 在主機模式按 `...` 鍵 → 打開 **RPGM Deck Bridge**。
2. 在「**RPGM 遊戲注入管理**」找到你的 RPG Maker MV / MZ 遊戲（非 Steam 遊戲可在上方輸入資料夾路徑後重新掃描），點選 **一鍵注入**。
3. 啟動遊戲並讀取存檔。
4. 按 `...` 鍵回到側邊欄，上方會顯示綠燈 **● 已連線**，即可直接操作：
   - 全隊回滿 HP / MP
   - 金錢 +10,000 / +100,000
   - 無敵模式（God Mode）
   - 穿牆模式（No Clip）
   - 關閉隨機遇敵（No Encounter）
   - 移動速度調整（Slider 1～8，調回 0 恢復預設）
   - 強制開啟存檔畫面
   - 開關（Switch）與變數（Variable）即時寫入

## 注意事項
- `DeckyRPGMBridge.js` 透過 NW.js 內建的 Node.js `http` 模組監聽 `127.0.0.1:45910`（僅限本機，不對外開放）。
- 僅支援 **RPG Maker MV / MZ**（未加密打包 `js/plugins.js` 的桌面版本）。
- 遊戲內執行一次只會啟動一個橋接實例；若同時開兩款已注入的遊戲，只會連線到先啟動的那一款。

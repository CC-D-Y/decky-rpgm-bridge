import React, { useEffect, useState, useCallback } from "react";
import {
  ButtonItem,
  DropdownItem,
  PanelSection,
  PanelSectionRow,
  SliderField,
  ToggleField,
  TextField,
  staticClasses,
} from "@decky/ui";
import { callable, definePlugin, toaster } from "@decky/api";
import { FaGamepad } from "react-icons/fa";

type Lang = "zh-TW" | "zh-CN" | "en";
type LangSetting = "auto" | Lang;

const STORAGE_LANG_KEY = "decky_rpgm_bridge_lang";

function detectSystemLang(): Lang {
  try {
    const raw = (navigator.language || (navigator.languages && navigator.languages[0]) || "en").toLowerCase();
    if (raw.startsWith("zh-tw") || raw.startsWith("zh-hk") || raw.startsWith("zh-mo") || raw.includes("hant")) {
      return "zh-TW";
    }
    if (raw.startsWith("zh")) {
      return "zh-CN";
    }
  } catch {
    // ignore navigator errors
  }
  return "en";
}

const I18N: Record<Lang, Record<string, string>> = {
  "zh-TW": {
    secRunning: "目前執行中遊戲",
    noRunning: "未偵測到正在執行的 RPG Maker MV/MZ 遊戲",
    rescanRunning: "重新偵測執行中遊戲",
    runningInjectedNeedRestart: "已注入橋接（若未連線，請重開一次遊戲）",
    runningNotInjected: "尚未注入（點選注入後重開遊戲即可連線）",
    secLive: "即時控制",
    statusLabel: "狀態：",
    statusConnected: "● 已連線",
    statusWaitingSave: "● 已連線，等待讀取存檔",
    statusDisconnected: "○ 未偵測到已注入的執行中遊戲",
    gold: "金錢",
    map: "地圖",
    healParty: "全隊回滿 HP / MP",
    healPartyToast: "已全隊補滿 HP / MP",
    addGold10k: "金錢 +10,000",
    addGold100k: "金錢 +100,000",
    godMode: "無敵模式",
    godModeDesc: "戰鬥與地圖不扣 HP",
    noClip: "穿牆模式",
    noClipDesc: "可無視地形與障礙物移動",
    noEncounter: "關閉遇敵",
    noEncounterDesc: "地圖走動不會隨機遇敵",
    moveSpeed: "移動速度",
    defaultSpeed: "預設",
    moveSpeedDesc: "調到 0 恢復遊戲預設速度",
    openSave: "強制開啟存檔畫面",
    openSaveToast: "已開啟存檔畫面",
    secVars: "開關 / 變數",
    switchId: "開關 ID (Switch)",
    setOn: "設為 ON",
    setOff: "設為 OFF",
    varId: "變數 ID (Variable)",
    varVal: "變數新數值",
    writeVar: "寫入變數",
    secGames: "資料夾掃描（手動）",
    customPath: "額外掃描資料夾（選填，如 /home/deck/Games）",
    scanning: "掃描中...",
    scanFolders: "掃描 Steam 與自訂資料夾",
    scanHint: "預設不自動掃描硬碟，需要一次管理所有遊戲時再點擊上方按鈕。",
    noGames: "未在資料夾找到 MV/MZ 遊戲，可在上方填入非 Steam 遊戲資料夾路徑。",
    injectedDesc: "已注入橋接（點選還原）",
    notInjectedDesc: "未注入（點選一鍵注入）",
    btnUninject: "移除注入並還原",
    btnInject: "一鍵注入",
    secSettings: "外掛設定",
    language: "介面語言",
    actionFailed: "執行失敗",
    gameNotReady: "遊戲尚未就緒",
    opFailed: "操作失敗",
    unknownError: "未知錯誤",
  },
  "zh-CN": {
    secRunning: "当前运行中游戏",
    noRunning: "未检测到正在运行的 RPG Maker MV/MZ 游戏",
    rescanRunning: "重新检测运行中游戏",
    runningInjectedNeedRestart: "已注入桥接（若未连接，请重启一次游戏）",
    runningNotInjected: "尚未注入（点击注入后重启游戏即可连接）",
    secLive: "实时控制",
    statusLabel: "状态：",
    statusConnected: "● 已连接",
    statusWaitingSave: "● 已连接，等待读取存档",
    statusDisconnected: "○ 未检测到已注入的运行中游戏",
    gold: "金钱",
    map: "地图",
    healParty: "全队回满 HP / MP",
    healPartyToast: "已全队补满 HP / MP",
    addGold10k: "金钱 +10,000",
    addGold100k: "金钱 +100,000",
    godMode: "无敌模式",
    godModeDesc: "战斗与地图不扣 HP",
    noClip: "穿墙模式",
    noClipDesc: "可无视地形与障碍物移动",
    noEncounter: "关闭遇敌",
    noEncounterDesc: "地图走动不会随机遇敌",
    moveSpeed: "移动速度",
    defaultSpeed: "默认",
    moveSpeedDesc: "调到 0 恢复游戏默认速度",
    openSave: "强制打开存档界面",
    openSaveToast: "已打开存档界面",
    secVars: "开关 / 变量",
    switchId: "开关 ID (Switch)",
    setOn: "设为 ON",
    setOff: "设为 OFF",
    varId: "变量 ID (Variable)",
    varVal: "变量新数值",
    writeVar: "写入变量",
    secGames: "文件夹扫描（手动）",
    customPath: "额外扫描文件夹（选填，如 /home/deck/Games）",
    scanning: "扫描中...",
    scanFolders: "扫描 Steam 与自定义文件夹",
    scanHint: "默认不自动扫描硬盘，需要批量管理游戏时再点击上方按钮。",
    noGames: "未在文件夹找到 MV/MZ 游戏，可在上方填入非 Steam 游戏文件夹路径。",
    injectedDesc: "已注入桥接（点击还原）",
    notInjectedDesc: "未注入（点击一键注入）",
    btnUninject: "移除注入并还原",
    btnInject: "一键注入",
    secSettings: "插件设置",
    language: "界面语言",
    actionFailed: "执行失败",
    gameNotReady: "游戏尚未就绪",
    opFailed: "操作失败",
    unknownError: "未知错误",
  },
  en: {
    secRunning: "Running Game",
    noRunning: "No running RPG Maker MV/MZ game detected",
    rescanRunning: "Refresh Running Games",
    runningInjectedNeedRestart: "Injected (restart game once if not connected)",
    runningNotInjected: "Not injected (inject & restart game to connect)",
    secLive: "Live Control",
    statusLabel: "Status: ",
    statusConnected: "● Connected",
    statusWaitingSave: "● Connected, waiting for save",
    statusDisconnected: "○ No running injected game",
    gold: "Gold",
    map: "Map",
    healParty: "Full Heal Party (HP / MP)",
    healPartyToast: "Party HP / MP restored",
    addGold10k: "Gold +10,000",
    addGold100k: "Gold +100,000",
    godMode: "God Mode",
    godModeDesc: "Prevent HP loss in battle and map",
    noClip: "No Clip",
    noClipDesc: "Walk through walls and obstacles",
    noEncounter: "No Encounters",
    noEncounterDesc: "Disable random encounters",
    moveSpeed: "Move Speed",
    defaultSpeed: "Default",
    moveSpeedDesc: "Set to 0 to restore default speed",
    openSave: "Force Open Save Menu",
    openSaveToast: "Save menu opened",
    secVars: "Switches & Variables",
    switchId: "Switch ID",
    setOn: "Set ON",
    setOff: "Set OFF",
    varId: "Variable ID",
    varVal: "New Value",
    writeVar: "Write Variable",
    secGames: "Folder Scan (Manual)",
    customPath: "Extra scan folder (optional, e.g. /home/deck/Games)",
    scanning: "Scanning...",
    scanFolders: "Scan Steam & Custom Folders",
    scanHint: "Disk scanning is off by default. Click above if you want to manage all installed games.",
    noGames: "No MV/MZ games found. Add a custom folder above for non-Steam games.",
    injectedDesc: "Injected (click to restore)",
    notInjectedDesc: "Not injected (click to inject)",
    btnUninject: "Uninject & Restore",
    btnInject: "Inject Bridge",
    secSettings: "Plugin Settings",
    language: "Language",
    actionFailed: "Action Failed",
    gameNotReady: "Game save is not loaded yet",
    opFailed: "Operation Failed",
    unknownError: "Unknown error",
  },
};

const LANG_OPTIONS = [
  { data: "auto" as LangSetting, label: "Auto (System)" },
  { data: "en" as LangSetting, label: "English" },
  { data: "zh-TW" as LangSetting, label: "繁體中文" },
  { data: "zh-CN" as LangSetting, label: "简体中文" },
];

function getInitialLangSetting(): LangSetting {
  try {
    const saved = localStorage.getItem(STORAGE_LANG_KEY);
    if (saved === "auto" || saved === "zh-TW" || saved === "zh-CN" || saved === "en") {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return "auto";
}

interface GameEntry {
  name: string;
  path: string;
  engine: "MV" | "MZ";
  injected: boolean;
  hasBackup: boolean;
}

interface BridgeStatus {
  ok: boolean;
  connected?: boolean;
  inGame?: boolean;
  engine?: string;
  gold?: number;
  mapId?: number;
  x?: number;
  y?: number;
  partySize?: number;
  godMode?: boolean;
  noClip?: boolean;
  noEncounter?: boolean;
  moveSpeed?: number;
  moveSpeedLocked?: boolean;
  error?: string;
}

const scanRunningGames = callable<[], { ok: boolean; games: GameEntry[] }>("scan_running_games");
const scanGames = callable<[customDirs?: string[]], { ok: boolean; games: GameEntry[] }>("scan_games");
const injectGame = callable<[gamePath: string], { ok: boolean; message?: string; error?: string }>("inject_game");
const uninjectGame = callable<[gamePath: string], { ok: boolean; message?: string; error?: string }>("uninject_game");
const getBridgeStatus = callable<[], BridgeStatus>("bridge_status");
const sendBridgeAction = callable<[payload: Record<string, unknown>], Record<string, unknown>>("bridge_action");

function Content() {
  const [langSetting, setLangSetting] = useState<LangSetting>(getInitialLangSetting);
  const [status, setStatus] = useState<BridgeStatus>({ ok: false, connected: false });
  const [runningGames, setRunningGames] = useState<GameEntry[]>([]);
  const [games, setGames] = useState<GameEntry[]>([]);
  const [hasScannedFolders, setHasScannedFolders] = useState(false);
  const [loadingGames, setLoadingGames] = useState(false);
  const [customPath, setCustomPath] = useState("");
  const [switchId, setSwitchId] = useState("1");
  const [varId, setVarId] = useState("1");
  const [varVal, setVarVal] = useState("0");

  const resolvedLang: Lang = langSetting === "auto" ? detectSystemLang() : langSetting;
  const t = I18N[resolvedLang];

  const handleLangChange = (newLang: LangSetting) => {
    setLangSetting(newLang);
    try {
      localStorage.setItem(STORAGE_LANG_KEY, newLang);
    } catch {
      // ignore storage errors
    }
  };

  const refreshStatusAndRunning = useCallback(async () => {
    try {
      const [statusRes, runningRes] = await Promise.all([getBridgeStatus(), scanRunningGames()]);
      setStatus(statusRes);
      if (runningRes.ok) {
        setRunningGames(runningRes.games);
      }
    } catch {
      setStatus({ ok: false, connected: false });
    }
  }, []);

  const refreshGames = useCallback(async () => {
    setLoadingGames(true);
    try {
      const customDirs = customPath.trim() ? [customPath.trim()] : undefined;
      const res = await scanGames(customDirs);
      if (res.ok) {
        setGames(res.games);
        setHasScannedFolders(true);
      }
    } finally {
      setLoadingGames(false);
    }
  }, [customPath]);

  useEffect(() => {
    refreshStatusAndRunning();
    const timer = setInterval(refreshStatusAndRunning, 2500);
    return () => clearInterval(timer);
  }, [refreshStatusAndRunning]);

  const runAction = async (payload: Record<string, unknown>, toastBody?: string) => {
    const res = await sendBridgeAction(payload);
    if (res.ok) {
      if (toastBody) {
        toaster.toast({ title: "RPGM Bridge", body: toastBody });
      }
      await refreshStatusAndRunning();
    } else {
      toaster.toast({
        title: t.actionFailed,
        body: String(res.error || t.gameNotReady),
      });
    }
  };

  const handleToggleInject = async (game: GameEntry) => {
    const res = game.injected ? await uninjectGame(game.path) : await injectGame(game.path);
    if (res.ok) {
      toaster.toast({
        title: "RPGM Bridge",
        body: res.message || (game.injected ? t.btnUninject : t.btnInject),
      });
      await refreshStatusAndRunning();
      if (hasScannedFolders) {
        await refreshGames();
      }
    } else {
      toaster.toast({ title: t.opFailed, body: res.error || t.unknownError });
    }
  };

  return (
    <>
      {/* 區塊一：即時連線與修改控制 */}
      <PanelSection title={t.secLive}>
        <PanelSectionRow>
          <div style={{ fontSize: "13px", lineHeight: 1.5, padding: "4px 0" }}>
            {t.statusLabel}
            {status.connected ? (
              status.inGame ? (
                <span style={{ color: "#5ce65c", fontWeight: 600 }}>
                  {t.statusConnected} ({status.engine})
                </span>
              ) : (
                <span style={{ color: "#f5c542", fontWeight: 600 }}>
                  {t.statusWaitingSave}
                </span>
              )
            ) : (
              <span style={{ color: "#aaa" }}>{t.statusDisconnected}</span>
            )}
            {status.inGame && (
              <div style={{ color: "#ccc", marginTop: "4px" }}>
                {t.gold}: {status.gold} ｜ {t.map}: #{status.mapId} ({status.x}, {status.y})
              </div>
            )}
          </div>
        </PanelSectionRow>

        {status.inGame && (
          <>
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                onClick={() => runAction({ type: "heal_party" }, t.healPartyToast)}
              >
                {t.healParty}
              </ButtonItem>
            </PanelSectionRow>

            <PanelSectionRow>
              <ButtonItem
                layout="below"
                onClick={() => runAction({ type: "add_gold", amount: 10000 }, t.addGold10k)}
              >
                {t.addGold10k}
              </ButtonItem>
            </PanelSectionRow>

            <PanelSectionRow>
              <ButtonItem
                layout="below"
                onClick={() => runAction({ type: "add_gold", amount: 100000 }, t.addGold100k)}
              >
                {t.addGold100k}
              </ButtonItem>
            </PanelSectionRow>

            <PanelSectionRow>
              <ToggleField
                label={t.godMode}
                description={t.godModeDesc}
                checked={Boolean(status.godMode)}
                onChange={(checked) => runAction({ type: "set_god_mode", value: checked })}
              />
            </PanelSectionRow>

            <PanelSectionRow>
              <ToggleField
                label={t.noClip}
                description={t.noClipDesc}
                checked={Boolean(status.noClip)}
                onChange={(checked) => runAction({ type: "set_noclip", value: checked })}
              />
            </PanelSectionRow>

            <PanelSectionRow>
              <ToggleField
                label={t.noEncounter}
                description={t.noEncounterDesc}
                checked={Boolean(status.noEncounter)}
                onChange={(checked) => runAction({ type: "set_no_encounter", value: checked })}
              />
            </PanelSectionRow>

            <PanelSectionRow>
              <SliderField
                label={`${t.moveSpeed} (${status.moveSpeedLocked ? status.moveSpeed : t.defaultSpeed})`}
                description={t.moveSpeedDesc}
                value={status.moveSpeedLocked ? Number(status.moveSpeed || 4) : 0}
                min={0}
                max={8}
                step={1}
                showValue
                onChange={(val) => runAction({ type: "set_move_speed", value: val })}
              />
            </PanelSectionRow>

            <PanelSectionRow>
              <ButtonItem
                layout="below"
                onClick={() => runAction({ type: "open_save" }, t.openSaveToast)}
              >
                {t.openSave}
              </ButtonItem>
            </PanelSectionRow>
          </>
        )}
      </PanelSection>

      {/* 區塊二：目前執行中遊戲（透過 /proc 自動偵測） */}
      <PanelSection title={t.secRunning}>
        {runningGames.length === 0 ? (
          <PanelSectionRow>
            <div style={{ fontSize: "12px", color: "#aaa" }}>{t.noRunning}</div>
          </PanelSectionRow>
        ) : (
          runningGames.map((g) => (
            <PanelSectionRow key={g.path}>
              <ButtonItem
                layout="below"
                label={`${g.name} [${g.engine}]`}
                description={g.injected ? t.runningInjectedNeedRestart : t.runningNotInjected}
                onClick={() => handleToggleInject(g)}
              >
                {g.injected ? t.btnUninject : t.btnInject}
              </ButtonItem>
            </PanelSectionRow>
          ))
        )}
        <PanelSectionRow>
          <ButtonItem layout="below" onClick={refreshStatusAndRunning}>
            {t.rescanRunning}
          </ButtonItem>
        </PanelSectionRow>
      </PanelSection>

      {/* 區塊三：開關 / 變數 */}
      {status.inGame && (
        <PanelSection title={t.secVars}>
          <PanelSectionRow>
            <TextField
              label={t.switchId}
              value={switchId}
              onChange={(e) => setSwitchId(e.target.value)}
            />
          </PanelSectionRow>
          <PanelSectionRow>
            <ButtonItem
              layout="below"
              onClick={() =>
                runAction(
                  { type: "set_switch", id: Number(switchId), value: true },
                  `Switch #${switchId} -> ON`
                )
              }
            >
              {t.setOn}
            </ButtonItem>
          </PanelSectionRow>
          <PanelSectionRow>
            <ButtonItem
              layout="below"
              onClick={() =>
                runAction(
                  { type: "set_switch", id: Number(switchId), value: false },
                  `Switch #${switchId} -> OFF`
                )
              }
            >
              {t.setOff}
            </ButtonItem>
          </PanelSectionRow>

          <PanelSectionRow>
            <TextField
              label={t.varId}
              value={varId}
              onChange={(e) => setVarId(e.target.value)}
            />
          </PanelSectionRow>
          <PanelSectionRow>
            <TextField
              label={t.varVal}
              value={varVal}
              onChange={(e) => setVarVal(e.target.value)}
            />
          </PanelSectionRow>
          <PanelSectionRow>
            <ButtonItem
              layout="below"
              onClick={() =>
                runAction(
                  {
                    type: "set_variable",
                    id: Number(varId),
                    value: Number.isNaN(Number(varVal)) ? varVal : Number(varVal),
                  },
                  `Var #${varId} -> ${varVal}`
                )
              }
            >
              {t.writeVar}
            </ButtonItem>
          </PanelSectionRow>
        </PanelSection>
      )}

      {/* 區塊四：手動資料夾掃描（預設不自動執行） */}
      <PanelSection title={t.secGames}>
        <PanelSectionRow>
          <TextField
            label={t.customPath}
            value={customPath}
            onChange={(e) => setCustomPath(e.target.value)}
          />
        </PanelSectionRow>
        <PanelSectionRow>
          <ButtonItem layout="below" disabled={loadingGames} onClick={refreshGames}>
            {loadingGames
              ? t.scanning
              : hasScannedFolders
              ? `${t.scanFolders} (${games.length})`
              : t.scanFolders}
          </ButtonItem>
        </PanelSectionRow>

        {!hasScannedFolders && !loadingGames && (
          <PanelSectionRow>
            <div style={{ fontSize: "12px", color: "#aaa" }}>{t.scanHint}</div>
          </PanelSectionRow>
        )}

        {hasScannedFolders && games.length === 0 && !loadingGames && (
          <PanelSectionRow>
            <div style={{ fontSize: "12px", color: "#aaa" }}>{t.noGames}</div>
          </PanelSectionRow>
        )}

        {games.map((g) => (
          <PanelSectionRow key={g.path}>
            <ButtonItem
              layout="below"
              label={`${g.name} [${g.engine}]`}
              description={g.injected ? t.injectedDesc : t.notInjectedDesc}
              onClick={() => handleToggleInject(g)}
            >
              {g.injected ? t.btnUninject : t.btnInject}
            </ButtonItem>
          </PanelSectionRow>
        ))}
      </PanelSection>

      {/* 區塊五：外掛設定（語言切換） */}
      <PanelSection title={t.secSettings}>
        <PanelSectionRow>
          <DropdownItem
            label={t.language}
            rgOptions={LANG_OPTIONS}
            selectedOption={langSetting}
            onChange={(option) => handleLangChange(option.data as LangSetting)}
          />
        </PanelSectionRow>
      </PanelSection>
    </>
  );
}

export default definePlugin(() => {
  return {
    name: "RPGM Deck Bridge",
    titleView: <div className={staticClasses.Title}>RPGM Deck Bridge</div>,
    content: <Content />,
    icon: <FaGamepad />,
    onDismount() {},
  };
});

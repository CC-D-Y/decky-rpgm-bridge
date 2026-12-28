import React, { useEffect, useState, useCallback, useMemo, useRef } from "react";
import {
  ButtonItem,
  ConfirmModal,
  DialogButton,
  DropdownItem,
  Focusable,
  GamepadButton,
  ModalRoot,
  PanelSection,
  PanelSectionRow,
  Router,
  SliderField,
  TextField,
  ToggleField,
  showModal,
  staticClasses,
} from "@decky/ui";
import { callable, definePlugin, toaster } from "@decky/api";
import { FaGamepad } from "react-icons/fa";

type Lang = "zh-TW" | "zh-CN" | "en";
type LangSetting = "auto" | Lang;
type TabKey = "quick" | "party" | "items" | "map" | "vars" | "manage";
type ItemCategory = "items" | "weapons" | "armors";

const STORAGE_LANG_KEY = "decky_rpgm_bridge_lang";
const STORAGE_PINNED_VARS_KEY = "decky_rpgm_bridge_pinned_vars_v1";
const STORAGE_PARTY_LAYOUT_KEY = "decky_rpgm_bridge_party_layout_v2";
const STORAGE_FAST_TP_KEY = "decky_rpgm_bridge_fast_tp";
const EXPECTED_BRIDGE_VERSION = "1.3.4";

type BaseFieldKey = "level" | "exp" | "hp" | "mhp" | "mp" | "mmp" | "atk" | "def" | "mat" | "mdf" | "agi" | "luk";

const DEFAULT_BASE_FIELDS: BaseFieldKey[] = [
  "level", "exp", "hp", "mhp", "mp", "mmp", "atk", "def", "mat", "mdf", "agi", "luk",
];

interface LayoutField {
  kind: "base" | "var" | "prop";
  key: string;
  alias?: string;
  hidden?: boolean;
}

type PartyLayoutMap = Record<string, Record<string, LayoutField[]>>;

function createDefaultLayout(legacyVarIds: number[] = []): LayoutField[] {
  const base: LayoutField[] = DEFAULT_BASE_FIELDS.map((k) => ({ kind: "base", key: k }));
  const vars: LayoutField[] = legacyVarIds.map((id) => ({ kind: "var", key: String(id) }));
  return [...base, ...vars];
}

function loadPartyLayoutMap(): PartyLayoutMap {
  try {
    const raw = localStorage.getItem(STORAGE_PARTY_LAYOUT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") return parsed as PartyLayoutMap;
    }
    // Migrate legacy v1 pinned vars if present
    const legacyRaw = localStorage.getItem(STORAGE_PINNED_VARS_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as Record<string, Record<string, number[]>>;
      const migrated: PartyLayoutMap = {};
      Object.keys(legacy || {}).forEach((gKey) => {
        migrated[gKey] = {};
        Object.keys(legacy[gKey] || {}).forEach((aKey) => {
          migrated[gKey][aKey] = createDefaultLayout(legacy[gKey][aKey] || []);
        });
      });
      return migrated;
    }
  } catch {
    // ignore storage errors
  }
  return {};
}

function savePartyLayoutMap(map: PartyLayoutMap) {
  try {
    localStorage.setItem(STORAGE_PARTY_LAYOUT_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

// Lightweight Trad / Simp / Japanese Kanji equivalence table for cross-script search
const KANJI_GROUPS = [
  "氣气気", "體体", "經经経", "驗验験", "劍剑剣", "藥药薬", "戰战戦",
  "數数", "點点", "寶宝", "學学", "廣广広", "轉转転", "覺觉覚",
  "國国", "圖图図", "變变変", "實实実", "滿满満", "當当", "現现",
  "殘残", "鐵铁鉄", "銀银", "錢钱銭", "買买", "賣卖売", "強强",
  "雙双", "聲声", "愛爱", "親亲", "戀恋", "選选", "擇择択", "關关関",
  "開开", "門门", "頭头", "髮发髪", "顏颜顔", "繪绘絵", "畫画",
  "裝装", "備备", "術术", "擊击撃", "禦御", "會会", "機机", "時时",
  "間间", "場场", "階阶", "級级", "種种", "類类", "屬属", "態态",
  "條条", "紅红", "藍蓝", "綠绿緑", "黑黒", "黃黄", "龍龙竜",
  "獸兽獣", "惡恶悪", "靈灵霊", "聖圣", "書书", "紙纸", "鑰钥",
  "證证証", "許许", "願愿", "謝谢", "禮礼", "優优", "廢废廃", "棄弃",
  "護护", "總总総", "萬万", "與与", "無无", "歸归帰", "離离", "難难",
  "單单単", "獨独", "擊击", "殺杀", "傷伤", "療疗", "回復", "對对対",
];

const KANJI_NORM_MAP: Record<string, string> = {};
KANJI_GROUPS.forEach((group) => {
  const canonical = group[0];
  for (let i = 1; i < group.length; i++) {
    KANJI_NORM_MAP[group[i]] = canonical;
  }
});

function normalizeSearchText(input: string): string {
  const nfkc = input.normalize("NFKC").toLowerCase();
  let out = "";
  for (let i = 0; i < nfkc.length; i++) {
    const ch = nfkc[i];
    out += KANJI_NORM_MAP[ch] || ch;
  }
  return out;
}

type PinnedVarsMap = Record<string, Record<string, number[]>>;

function loadPinnedVars(): PinnedVarsMap {
  try {
    const raw = localStorage.getItem(STORAGE_PINNED_VARS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") return parsed as PinnedVarsMap;
    }
  } catch {
    // ignore storage errors
  }
  return {};
}

function savePinnedVars(map: PinnedVarsMap) {
  try {
    localStorage.setItem(STORAGE_PINNED_VARS_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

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
    tabQuick: "常用",
    tabParty: "角色",
    tabItems: "道具",
    tabMap: "地圖",
    tabVars: "變數",
    tabManage: "管理",
    btnPrevPage: "◀ 上一頁",
    btnNextPage: "下一頁 ▶",
    statusConnected: "● 已連線",
    statusWaitingSave: "● 已連線，等待讀取存檔",
    statusDisconnected: "○ 未連線",
    bannerNeedRestart: "已注入橋接！請重新啟動遊戲以生效",
    bannerOldBridge: "偵測到舊版遊戲橋接腳本！請到「管理」點選「更新橋接腳本」並重開遊戲，否則角色/道具/地圖清單會空白。",
    btnUpdateBridge: "更新橋接腳本",
    btnRestartGame: "↻ 重啟目前遊戲",
    btnRestartGameConfirm: "再按一次確定重啟（未存檔會遺失）",
    restartGameToast: "正在透過 Steam 重新啟動遊戲...",
    restartGameUnsupported: "找不到執行中的 Steam 遊戲 AppID，請手動重開遊戲",
    mapPreviewHint: "點擊地圖任一格選取目標座標",
    mapSearchPlaceholder: "搜尋地圖名稱或 ID",
    mapCurrentBadge: "目前",
    btnCurrentMap: "📍 目前地圖",
    mapLegendFloor: "可走地板",
    mapLegendWall: "牆/障礙",
    mapLegendDoor: "門/傳送",
    mapLegendEvent: "事件",
    mapLegendReward: "寶箱/隱藏",
    mapLegendClaimed: "已領",
    mapHiddenBadge: "隱藏",
    mapClaimedBadge: "已領取",
    mapLegendPlayer: "目前",
    mapLegendTarget: "目標",
    mapEventAtPos: "事件",
    btnExpandMap: "🔍 放大檢視地圖",
    mapModalClose: "關閉",
    mapZoomFit: "適中",
    mapCenterPlayer: "🎯 主角",
    mapCenterTarget: "🎯 目標",
    mapPadHint: "🎮 十字鍵: 移格 · A: 傳送 · L1/R1: 縮放 · X: 回主角 · B: 關閉",
    miniPadFocusHint: "按 A 進入十字鍵微調格子",
    miniPadActiveHint: "🎮 微調中：十字鍵移格 · A 傳送 · B 退出",
    fastTeleportLabel: "快速傳送（不詢問）",
    fastTeleportDesc: "開啟後可直接傳送，且連點地圖同一格兩下即立刻傳送",
    inBattleBadge: "戰鬥中",
    gold: "金錢",
    map: "地圖",
    notConnectedHint: "目前尚未連線。請先到「管理」分頁注入遊戲並重新啟動遊戲，讀取存檔後即可使用。",
    goManage: "前往「管理」分頁",
    // Quick
    secQuick: "常用修改",
    healParty: "全隊回滿 HP / MP",
    healPartyToast: "已全隊補滿 HP / MP",
    customGoldLabel: "自訂金錢數值",
    currentGoldHint: "目前",
    addGold: "增加此金額",
    setGold: "直接設為此金額",
    goldUpdated: "金錢已更新",
    godMode: "無敵模式",
    godModeDesc: "戰鬥與地圖不扣 HP",
    noClip: "穿牆模式",
    noClipDesc: "無視障礙物移動（小心別走出地圖邊界）",
    noEncounter: "關閉遇敵",
    noEncounterDesc: "地圖移動不會隨機遇敵",
    moveSpeed: "移動速度",
    defaultText: "預設",
    moveSpeedDesc: "調回 0 恢復遊戲預設移動速度",
    gameSpeed: "遊戲整體倍速",
    gameSpeedDesc: "連對話與戰鬥動畫一併加速（1x 預設）",
    secBattle: "戰鬥快捷（目前在戰鬥中）",
    battleWin: "戰鬥一鍵勝利",
    battleEscape: "強制逃跑",
    enemyHp1: "敵人 HP 歸 1",
    openSave: "強制開啟存檔畫面",
    openSaveToast: "已開啟存檔畫面",
    unstuckEvent: "🧰 劇情卡死脫困（中止當前事件）",
    unstuckEventToast: "已中止當前事件並恢復移動",
    warnUnstuckTitle: "確定要強制中止目前事件？",
    warnUnstuckDesc: "這會強制結束地圖上正在跑的演出與對話、解除移動鎖定並恢復畫面亮度。若在正常劇情中途執行可能會跳過該段事件，建議卡死時再使用。",
    secActorSkills: "角色技能管理",
    btnToggleSkills: "✨ 展開技能管理（學會 / 遺忘）",
    btnHideSkills: "收起技能管理",
    skillFilterAll: "全部技能",
    skillFilterLearned: "僅看已學會",
    searchSkill: "搜尋技能名稱或 ID（支援中/日/英）",
    btnLearnSkill: "學會",
    btnForgetSkill: "遺忘",
    skillTraitBadge: "裝備附帶",
    skillLearnedToast: "已學會技能",
    skillForgottenToast: "已遺忘技能",
    noSkillsMatch: "找不到符合的技能",
    // Party
    secParty: "隊伍角色能力",
    loadParty: "重新讀取隊伍資料",
    selectActor: "選擇角色",
    level: "等級 (Lv)",
    exp: "經驗值 (EXP)",
    hp: "當前 HP",
    mhp: "最大 HP",
    mp: "當前 MP",
    mmp: "最大 MP",
    atk: "攻擊 (ATK)",
    def: "防禦 (DEF)",
    mat: "魔攻 (MAT)",
    mdf: "魔防 (MDF)",
    agi: "敏捷 (AGI)",
    luk: "幸運 (LUK)",
    applyActor: "套用全部角色數值（輸入完離開即自動套用）",
    actorUpdated: "已更新角色數值",
    btnClear: "清除搜尋",
    secActorCustomProps: "角色自動偵測的額外屬性",
    applyProp: "套用",
    propUpdated: "已更新自訂屬性",
    secActorPinned: "角色自訂綁定數值（心情 / 熟練 / 好感等）",
    noPinnedVars: "尚未加入自訂數值，可在下方搜尋遊戲變數加入此角色。",
    btnSaveVal: "寫入",
    btnRemove: "刪除",
    btnEditLayout: "編輯欄位",
    btnDoneLayout: "完成編輯",
    btnRestoreHidden: "還原全部隱藏的基礎欄位",
    editFieldModalTitle: "管理角色欄位",
    editFieldAliasLabel: "自訂顯示名稱（留空使用原名）",
    btnMoveUp: "↑ 上移",
    btnMoveDown: "↓ 下移",
    btnHideField: "隱藏此基礎欄位",
    btnDeleteField: "刪除此自訂變數",
    btnCloseEditor: "收起",
    btnSaveAlias: "儲存名稱",
    editModeBanner: "✎ 編輯模式：下方輸入框為「自訂顯示名稱」（留空即恢復預設名稱）",
    renamePrefix: "✎ 改名：",
    warnPermDeleteTitle: "永久移除此自訂變數？",
    warnPermDeleteDesc: "移除後需重新從變數清單加入，確定要永久移除嗎？",
    secAddVarToActor: "搜尋並新增變數到此角色",
    addPinnedSearch: "搜尋變數名稱、ID 或輸入數值（如 170）",
    btnAddById: "依輸入的變數 ID 加入",
    btnSearchByValue: "依目前數值反查全部變數（含未命名）",
    valueMatchCount: "符合該數值的變數",
    noValueMatch: "找不到目前數值等於此數字的變數",
    btnAddVar: "＋ 加入",
    pinnedAdded: "已加入到此角色",
    pinnedRemoved: "已從此角色移除",
    // Items
    secItems: "道具 / 武器 / 防具",
    catItems: "消耗品",
    catWeapons: "武器",
    catArmors: "防具",
    searchItem: "搜尋名稱（支援中/日/英）",
    reloadCatalog: "重新載入清單",
    owned: "持有",
    noItemsMatch: "找不到符合的項目",
    itemsShownHint: "僅顯示前 25 筆，請輸入關鍵字縮小範圍",
    giveAll10: "一鍵當前分類全部 +10",
    btnCustomQty: "自訂",
    customQtyTitle: "設定道具數量",
    customQtyLabel: "目標持有數量（輸入 0 可清空）",
    // Adv
    secTeleport: "地圖傳送",
    loadMaps: "讀取地圖清單",
    selectMap: "選擇目標地圖",
    coordX: "目標 X 座標",
    coordY: "目標 Y 座標",
    teleportBtn: "立即傳送",
    secSwitchVar: "開關 / 變數（Switches & Variables）",
    switchId: "開關 ID",
    querySwitch: "查詢開關名稱與狀態",
    setOn: "設為 ON",
    setOff: "設為 OFF",
    varId: "變數 ID",
    queryVar: "查詢變數名稱與數值",
    varVal: "變數新數值",
    writeVar: "寫入變數",
    searchVarPlaceholder: "搜尋變數名稱（如：心情、熟練、好感）",
    loadVarsList: "載入所有已命名變數",
    varListHint: "點選下方任一變數即可帶入 ID 與現值修改",
    secVarScanner: "變數快照篩選器（找元氣 / 技能 / 好感）",
    scanTakeSnapshot: "1. 拍攝 / 重置變數快照",
    scanSnapshotReady: "快照已就緒，請回遊戲做動作後再按下方篩選（支援連續縮小）",
    scanCandidateCount: "目前候選變數數量",
    scanChanged: "有變動",
    scanIncreased: "增加了 (+)",
    scanDecreased: "減少了 (-)",
    scanUnchanged: "未變動",
    scanExactLabel: "固定數值篩選（選填，如 170 或 1）",
    scanExactBtn: "依此固定值篩選",
    scanPinToActor: "釘選至目前角色",
    scanEditVar: "帶入修改",
    scanResetToast: "已拍攝變數快照",
    scanNoSnapshot: "請先按「拍攝變數快照」或直接輸入固定值篩選",
    // Manage
    secRunning: "目前執行中遊戲（/proc）",
    noRunning: "未偵測到正在執行的 RPG Maker MV/MZ 遊戲",
    rescanRunning: "重新偵測執行中遊戲",
    runningInjectedNeedRestart: "已注入（請重新啟動遊戲以載入橋接）",
    runningNotInjected: "尚未注入（點選注入後請重開遊戲）",
    secGames: "資料夾掃描（手動）",
    customPath: "額外掃描資料夾（選填，如 /home/deck/Games）",
    scanning: "掃描中...",
    scanFolders: "掃描 Steam / 非 Steam 捷徑與自訂資料夾",
    scanHint: "預設不自動掃描硬碟，需要一次管理所有遊戲時再點擊上方按鈕。",
    noGames: "未找到 MV/MZ 遊戲，可在上方填入非 Steam 遊戲資料夾路徑。",
    injectedDesc: "已注入橋接（點選還原）",
    notInjectedDesc: "未注入（點選一鍵注入）",
    btnUninject: "移除注入並還原",
    btnInject: "一鍵注入",
    injectSuccessToast: "注入成功！請重新啟動遊戲以生效",
    uninjectSuccessToast: "已移除注入並還原原始 plugins.js",
    secSettings: "外掛設定",
    language: "介面語言",
    // Confirm dialogs
    confirmOk: "確定執行",
    confirmCancel: "取消",
    warnAllItemsTitle: "確定要一鍵獲得全部項目？",
    warnAllItemsDesc: "這會將當前分類中的所有項目（包含隱藏或劇情關鍵道具）全部 +10，可能會破壞探索樂趣或造成劇情觸發異常。建議先存檔再執行。",
    warnTeleportTitle: "確定要執行地圖傳送？",
    warnTeleportDesc: "直接傳送可能會進入未解鎖的劇情區域、黑畫面或卡在牆壁裡（若卡住可開啟「穿牆模式」脫困）。建議先存檔再傳送。",
    warnForceSaveTitle: "確定要強制開啟存檔畫面？",
    warnForceSaveDesc: "在劇情演出或特殊事件中途存檔，可能導致讀取存檔後事件卡死。請確認目前處於可自由行動狀態。",
    warnSwitchTitle: "確定要修改遊戲開關（Switch）？",
    warnSwitchDesc: "直接改動內部開關可能導致主線劇情錯亂、任務跳過或無法推進。建議先備份存檔。",
    warnVarTitle: "確定要修改遊戲變數（Variable）？",
    warnVarDesc: "直接改動內部變數可能造成數值異常或劇情分支壞掉。建議先備份存檔。",
    warnBattleWinTitle: "確定要戰鬥一鍵勝利？",
    warnBattleWinDesc: "若這是一場「劇情必敗戰」，強制勝利可能會導致劇情卡住或觸發異常。",
    // Errors
    actionFailed: "執行失敗",
    gameNotReady: "遊戲尚未就緒",
    opFailed: "操作失敗",
    unknownError: "未知錯誤",
  },
  "zh-CN": {
    tabQuick: "常用",
    tabParty: "角色",
    tabItems: "道具",
    tabMap: "地图",
    tabVars: "变量",
    tabManage: "管理",
    btnPrevPage: "◀ 上一页",
    btnNextPage: "下一页 ▶",
    statusConnected: "● 已连接",
    statusWaitingSave: "● 已连接，等待读取存档",
    statusDisconnected: "○ 未连接",
    bannerNeedRestart: "已注入桥接！请重新启动游戏以生效",
    bannerOldBridge: "检测到旧版游戏桥接脚本！请到「管理」点击「更新桥接脚本」并重启游戏，否则角色/道具/地图列表会空白。",
    btnUpdateBridge: "更新桥接脚本",
    btnRestartGame: "↻ 重启当前游戏",
    btnRestartGameConfirm: "再按一次确定重启（未存档会丢失）",
    restartGameToast: "正在通过 Steam 重新启动游戏...",
    restartGameUnsupported: "找不到运行中的 Steam 游戏 AppID，请手动重启游戏",
    mapPreviewHint: "点击地图任一格选取目标坐标",
    mapSearchPlaceholder: "搜索地图名称或 ID",
    mapCurrentBadge: "当前",
    btnCurrentMap: "📍 当前地图",
    mapLegendFloor: "可走地板",
    mapLegendWall: "墙/障碍",
    mapLegendDoor: "门/传送",
    mapLegendEvent: "事件",
    mapLegendReward: "宝箱/隐藏",
    mapLegendClaimed: "已领",
    mapHiddenBadge: "隐藏",
    mapClaimedBadge: "已领取",
    mapLegendPlayer: "当前",
    mapLegendTarget: "目标",
    mapEventAtPos: "事件",
    btnExpandMap: "🔍 放大查看地图",
    mapModalClose: "关闭",
    mapZoomFit: "适中",
    mapCenterPlayer: "🎯 主角",
    mapCenterTarget: "🎯 目标",
    mapPadHint: "🎮 十字键: 移格 · A: 传送 · L1/R1: 缩放 · X: 回主角 · B: 关闭",
    miniPadFocusHint: "按 A 进入十字键微调格子",
    miniPadActiveHint: "🎮 微调中：十字键移格 · A 传送 · B 退出",
    fastTeleportLabel: "快速传送（不询问）",
    fastTeleportDesc: "开启后可直接传送，且连点地图同一格两下即立刻传送",
    inBattleBadge: "战斗中",
    gold: "金钱",
    map: "地图",
    notConnectedHint: "当前尚未连接。请先到「管理」分页注入游戏并重启游戏，读取存档后即可使用。",
    goManage: "前往「管理」分页",
    secQuick: "常用修改",
    healParty: "全队回满 HP / MP",
    healPartyToast: "已全队补满 HP / MP",
    customGoldLabel: "自定义金钱数值",
    currentGoldHint: "当前",
    addGold: "增加此金额",
    setGold: "直接设为此金额",
    goldUpdated: "金钱已更新",
    godMode: "无敌模式",
    godModeDesc: "战斗与地图不扣 HP",
    noClip: "穿墙模式",
    noClipDesc: "无视障碍物移动（小心别走出地图边界）",
    noEncounter: "关闭遇敌",
    noEncounterDesc: "地图移动不会随机遇敌",
    moveSpeed: "移动速度",
    defaultText: "默认",
    moveSpeedDesc: "调回 0 恢复游戏默认移动速度",
    gameSpeed: "游戏整体倍速",
    gameSpeedDesc: "连对话与战斗动画一并加速（1x 默认）",
    secBattle: "战斗快捷（当前在战斗中）",
    battleWin: "战斗一键胜利",
    battleEscape: "强制逃跑",
    enemyHp1: "敌人 HP 归 1",
    openSave: "强制打开存档界面",
    openSaveToast: "已打开存档界面",
    unstuckEvent: "🧰 剧情卡死脱困（中止当前事件）",
    unstuckEventToast: "已中止当前事件并恢复移动",
    warnUnstuckTitle: "确定要强制中止当前事件？",
    warnUnstuckDesc: "这会强制结束地图上正在运行的演出与对话、解除移动锁定并恢复画面亮度。若在正常剧情中途执行可能会跳过该段事件，建议卡死时再使用。",
    secActorSkills: "角色技能管理",
    btnToggleSkills: "✨ 展开技能管理（学会 / 遗忘）",
    btnHideSkills: "收起技能管理",
    skillFilterAll: "全部技能",
    skillFilterLearned: "仅看已学会",
    searchSkill: "搜索技能名称或 ID（支持中/日/英）",
    btnLearnSkill: "学会",
    btnForgetSkill: "遗忘",
    skillTraitBadge: "装备附带",
    skillLearnedToast: "已学会技能",
    skillForgottenToast: "已遗忘技能",
    noSkillsMatch: "找不到符合的技能",
    secParty: "队伍角色能力",
    loadParty: "重新读取队伍数据",
    selectActor: "选择角色",
    level: "等级 (Lv)",
    exp: "经验值 (EXP)",
    hp: "当前 HP",
    mhp: "最大 HP",
    mp: "当前 MP",
    mmp: "最大 MP",
    atk: "攻击 (ATK)",
    def: "防御 (DEF)",
    mat: "魔攻 (MAT)",
    mdf: "魔防 (MDF)",
    agi: "敏捷 (AGI)",
    luk: "幸运 (LUK)",
    applyActor: "应用全部角色数值（输入完离开即自动应用）",
    actorUpdated: "已更新角色数值",
    btnClear: "清除搜索",
    secActorCustomProps: "角色自动检测的额外属性",
    applyProp: "应用",
    propUpdated: "已更新自定义属性",
    secActorPinned: "角色自定义绑定数值（心情 / 熟练 / 好感等）",
    noPinnedVars: "尚未加入自定义数值，可在下方搜索游戏变量加入此角色。",
    btnSaveVal: "写入",
    btnRemove: "删除",
    btnEditLayout: "编辑栏位",
    btnDoneLayout: "完成编辑",
    btnRestoreHidden: "还原全部隐藏的基础栏位",
    editFieldModalTitle: "管理角色栏位",
    editFieldAliasLabel: "自定义显示名称（留空使用原名）",
    btnMoveUp: "↑ 上移",
    btnMoveDown: "↓ 下移",
    btnHideField: "隐藏此基础栏位",
    btnDeleteField: "删除此自定义变量",
    btnCloseEditor: "收起",
    btnSaveAlias: "保存名称",
    editModeBanner: "✎ 编辑模式：下方输入框为「自定义显示名称」（留空即恢复默认名称）",
    renamePrefix: "✎ 改名：",
    warnPermDeleteTitle: "永久移除此自定义变量？",
    warnPermDeleteDesc: "移除后需重新从变量列表加入，确定要永久移除吗？",
    secAddVarToActor: "搜索并新增变量到此角色",
    addPinnedSearch: "搜索变量名称、ID 或输入数值（如 170）",
    btnAddById: "按输入的变量 ID 加入",
    btnSearchByValue: "按当前数值反查全部变量（含未命名）",
    valueMatchCount: "符合该数值的变量",
    noValueMatch: "找不到当前数值等于此数字的变量",
    btnAddVar: "＋ 加入",
    pinnedAdded: "已加入到此角色",
    pinnedRemoved: "已从此角色移除",
    secItems: "道具 / 武器 / 防具",
    catItems: "消耗品",
    catWeapons: "武器",
    catArmors: "防具",
    searchItem: "搜索名称（支持中/日/英）",
    reloadCatalog: "重新加载列表",
    owned: "持有",
    noItemsMatch: "找不到符合的项目",
    itemsShownHint: "仅显示前 25 条，请输入关键字缩小范围",
    giveAll10: "一键当前分类全部 +10",
    btnCustomQty: "自定义",
    customQtyTitle: "设置道具数量",
    customQtyLabel: "目标持有数量（输入 0 可清空）",
    secTeleport: "地图传送",
    loadMaps: "读取地图列表",
    selectMap: "选择目标地图",
    coordX: "目标 X 坐标",
    coordY: "目标 Y 坐标",
    teleportBtn: "立即传送",
    secSwitchVar: "开关 / 变量（Switches & Variables）",
    switchId: "开关 ID",
    querySwitch: "查询开关名称与状态",
    setOn: "设为 ON",
    setOff: "设为 OFF",
    varId: "变量 ID",
    queryVar: "查询变量名称与数值",
    varVal: "变量新数值",
    writeVar: "写入变量",
    searchVarPlaceholder: "搜索变量名称（如：心情、熟练、好感）",
    loadVarsList: "加载所有已命名变量",
    varListHint: "点击下方任一变量即可带入 ID 与现值修改",
    secVarScanner: "变量快照筛选器（找元气 / 技能 / 好感）",
    scanTakeSnapshot: "1. 拍摄 / 重置变量快照",
    scanSnapshotReady: "快照已就绪，请回游戏做动作后再按下方筛选（支持连续缩小）",
    scanCandidateCount: "当前候选变量数量",
    scanChanged: "有变动",
    scanIncreased: "增加了 (+)",
    scanDecreased: "减少了 (-)",
    scanUnchanged: "未变动",
    scanExactLabel: "固定数值筛选（选填，如 170 或 1）",
    scanExactBtn: "按此固定值筛选",
    scanPinToActor: "钉选至当前角色",
    scanEditVar: "带入修改",
    scanResetToast: "已拍摄变量快照",
    scanNoSnapshot: "请先按「拍摄变量快照」或直接输入固定值筛选",
    secRunning: "当前运行中游戏（/proc）",
    noRunning: "未检测到正在运行的 RPG Maker MV/MZ 游戏",
    rescanRunning: "重新检测运行中游戏",
    runningInjectedNeedRestart: "已注入（请重新启动游戏以加载桥接）",
    runningNotInjected: "尚未注入（点击注入后请重启游戏）",
    secGames: "文件夹扫描（手动）",
    customPath: "额外扫描文件夹（选填，如 /home/deck/Games）",
    scanning: "扫描中...",
    scanFolders: "扫描 Steam / 非 Steam 快捷方式与自定义目录",
    scanHint: "默认不自动扫描硬盘，需要批量管理所有游戏时再点击上方按钮。",
    noGames: "未找到 MV/MZ 游戏，可在上方填入非 Steam 游戏文件夹路径。",
    injectedDesc: "已注入桥接（点击还原）",
    notInjectedDesc: "未注入（点击一键注入）",
    btnUninject: "移除注入并还原",
    btnInject: "一键注入",
    injectSuccessToast: "注入成功！请重新启动游戏以生效",
    uninjectSuccessToast: "已移除注入并还原原始 plugins.js",
    secSettings: "插件设置",
    language: "界面语言",
    confirmOk: "确定执行",
    confirmCancel: "取消",
    warnAllItemsTitle: "确定要一键获得全部项目？",
    warnAllItemsDesc: "这会将当前分类中的所有项目（包含隐藏或剧情关键道具）全部 +10，可能会影响游玩体验或导致剧情触发异常。建议先存档再执行。",
    warnTeleportTitle: "确定要执行地图传送？",
    warnTeleportDesc: "直接传送可能会进入未解锁剧情区域、黑屏或卡在墙里（若卡住可开启「穿墙模式」脱困）。建议先存档再传送。",
    warnForceSaveTitle: "确定要强制打开存档界面？",
    warnForceSaveDesc: "在剧情演出或事件中途存档，可能导致读档后事件卡死。请确认当前处于可自由移动状态。",
    warnSwitchTitle: "确定要修改游戏开关（Switch）？",
    warnSwitchDesc: "直接改动内部开关可能导致主线剧情错乱或无法推进。建议先备份存档。",
    warnVarTitle: "确定要修改游戏变量（Variable）？",
    warnVarDesc: "直接改动内部变量可能造成数值异常或剧情分支损坏。建议先备份存档。",
    warnBattleWinTitle: "确定要战斗一键胜利？",
    warnBattleWinDesc: "若这是一场「剧情必败战」，强制胜利可能会导致剧情卡住或触发异常。",
    actionFailed: "执行失败",
    gameNotReady: "游戏尚未就绪",
    opFailed: "操作失败",
    unknownError: "未知错误",
  },
  en: {
    tabQuick: "Quick",
    tabParty: "Party",
    tabItems: "Items",
    tabMap: "Map",
    tabVars: "Vars",
    tabManage: "Mgr",
    btnPrevPage: "◀ Prev",
    btnNextPage: "Next ▶",
    statusConnected: "● Connected",
    statusWaitingSave: "● Connected, waiting for save",
    statusDisconnected: "○ Disconnected",
    bannerNeedRestart: "Bridge injected! Please restart the game to activate.",
    bannerOldBridge: "Outdated game bridge detected! Go to Manage -> Update Bridge and restart the game, or Party/Items/Maps will be empty.",
    btnUpdateBridge: "Update Bridge Script",
    btnRestartGame: "↻ Restart Running Game",
    btnRestartGameConfirm: "Click again to confirm (unsaved progress lost)",
    restartGameToast: "Restarting game via Steam...",
    restartGameUnsupported: "Running Steam AppID not found. Please restart manually.",
    mapPreviewHint: "Tap any tile to pick target coordinates",
    mapSearchPlaceholder: "Search map name or ID",
    mapCurrentBadge: "Current",
    btnCurrentMap: "📍 Current Map",
    mapLegendFloor: "Walkable",
    mapLegendWall: "Wall",
    mapLegendDoor: "Door/Exit",
    mapLegendEvent: "Event",
    mapLegendReward: "Loot/Hidden",
    mapLegendClaimed: "Claimed",
    mapHiddenBadge: "Hidden",
    mapClaimedBadge: "Claimed",
    mapLegendPlayer: "You",
    mapLegendTarget: "Target",
    mapEventAtPos: "Event",
    btnExpandMap: "🔍 Expand Map View",
    mapModalClose: "Close",
    mapZoomFit: "Fit",
    mapCenterPlayer: "🎯 Player",
    mapCenterTarget: "🎯 Target",
    mapPadHint: "🎮 D-Pad: Move · A: Teleport · L1/R1: Zoom · X: Center · B: Close",
    miniPadFocusHint: "Press A for D-Pad fine-tuning",
    miniPadActiveHint: "🎮 D-Pad: Move · A: Teleport · B: Exit",
    fastTeleportLabel: "Fast Teleport (No Prompt)",
    fastTeleportDesc: "Skip confirmation and double-tap the same map tile to teleport immediately",
    inBattleBadge: "In Battle",
    gold: "Gold",
    map: "Map",
    notConnectedHint: "Not connected. Inject the game in the Manage tab, restart the game, and load a save.",
    goManage: "Go to Manage Tab",
    secQuick: "Quick Controls",
    healParty: "Full Heal Party (HP / MP)",
    healPartyToast: "Party HP / MP restored",
    customGoldLabel: "Custom Gold Amount",
    currentGoldHint: "Current",
    addGold: "Add Amount",
    setGold: "Set Exact Gold",
    goldUpdated: "Gold updated",
    godMode: "God Mode",
    godModeDesc: "Prevent HP loss in battle and map",
    noClip: "No Clip",
    noClipDesc: "Walk through walls (avoid walking out of map bounds)",
    noEncounter: "No Encounters",
    noEncounterDesc: "Disable random encounters",
    moveSpeed: "Move Speed",
    defaultText: "Default",
    moveSpeedDesc: "Set to 0 to restore default move speed",
    gameSpeed: "Game Speed",
    gameSpeedDesc: "Speed up animations, dialogue & battle (1x default)",
    secBattle: "Battle Actions (In Battle)",
    battleWin: "Instant Win Battle",
    battleEscape: "Force Escape",
    enemyHp1: "Set Enemies HP to 1",
    openSave: "Force Open Save Menu",
    openSaveToast: "Save menu opened",
    unstuckEvent: "🧰 Unstuck Event (Abort Cutscene)",
    unstuckEventToast: "Active event aborted & movement restored",
    warnUnstuckTitle: "Force abort active map event?",
    warnUnstuckDesc: "Clears the running map interpreter, closes stuck dialog boxes, unlocks movement, and restores screen brightness. Only use when soft-locked.",
    secActorSkills: "Actor Skill Manager",
    btnToggleSkills: "✨ Manage Skills (Learn / Forget)",
    btnHideSkills: "Hide Skill Manager",
    skillFilterAll: "All Skills",
    skillFilterLearned: "Learned Only",
    searchSkill: "Search skill name or ID",
    btnLearnSkill: "Learn",
    btnForgetSkill: "Forget",
    skillTraitBadge: "Trait",
    skillLearnedToast: "Learned skill",
    skillForgottenToast: "Forgot skill",
    noSkillsMatch: "No matching skills",
    secParty: "Party & Actor Stats",
    loadParty: "Reload Party Data",
    selectActor: "Select Actor",
    level: "Level",
    exp: "EXP",
    hp: "Current HP",
    mhp: "Max HP",
    mp: "Current MP",
    mmp: "Max MP",
    atk: "ATK",
    def: "DEF",
    mat: "MAT",
    mdf: "MDF",
    agi: "AGI",
    luk: "LUK",
    applyActor: "Apply All Stats (auto-applies on blur)",
    actorUpdated: "Actor stats updated",
    btnClear: "Clear",
    secActorCustomProps: "Detected Extra Actor Properties",
    applyProp: "Apply",
    propUpdated: "Custom property updated",
    secActorPinned: "Pinned Custom Stats (Mood / Skill / Affinity)",
    noPinnedVars: "No pinned stats yet. Search game variables below to add one to this actor.",
    btnSaveVal: "Set",
    btnRemove: "Remove",
    btnEditLayout: "Edit Fields",
    btnDoneLayout: "Done",
    btnRestoreHidden: "Restore Hidden Base Fields",
    editFieldModalTitle: "Manage Field",
    editFieldAliasLabel: "Custom Label (leave blank for default)",
    btnMoveUp: "↑ Move Up",
    btnMoveDown: "↓ Move Down",
    btnHideField: "Hide Base Field",
    btnDeleteField: "Remove Custom Variable",
    btnCloseEditor: "Close",
    btnSaveAlias: "Save Name",
    editModeBanner: "✎ Edit Mode: Text boxes below edit Display Names (clear to reset)",
    renamePrefix: "✎ Name: ",
    warnPermDeleteTitle: "Permanently remove this variable?",
    warnPermDeleteDesc: "You will need to search and add it again if removed. Continue?",
    secAddVarToActor: "Add Variable to This Actor",
    addPinnedSearch: "Search name, ID, or current value (e.g. 170)",
    btnAddById: "Add by Variable ID",
    btnSearchByValue: "Find ALL variables with exact value",
    valueMatchCount: "Variables matching value",
    noValueMatch: "No variables currently have this exact value",
    btnAddVar: "+ Add",
    pinnedAdded: "Added to actor",
    pinnedRemoved: "Removed from actor",
    secItems: "Items / Weapons / Armors",
    catItems: "Items",
    catWeapons: "Weapons",
    catArmors: "Armors",
    searchItem: "Search by name...",
    reloadCatalog: "Reload Catalog",
    owned: "Owned",
    noItemsMatch: "No matching items found",
    itemsShownHint: "Showing first 25 results. Type a keyword to narrow down.",
    giveAll10: "Add +10 to ALL in Category",
    btnCustomQty: "Set",
    customQtyTitle: "Set Item Quantity",
    customQtyLabel: "Target quantity (0 to clear)",
    secTeleport: "Map Teleport",
    loadMaps: "Load Map List",
    selectMap: "Target Map",
    coordX: "Target X",
    coordY: "Target Y",
    teleportBtn: "Teleport Now",
    secSwitchVar: "Switches & Variables",
    switchId: "Switch ID",
    querySwitch: "Query Switch Name & Value",
    setOn: "Set ON",
    setOff: "Set OFF",
    varId: "Variable ID",
    queryVar: "Query Variable Name & Value",
    varVal: "New Value",
    writeVar: "Write Variable",
    searchVarPlaceholder: "Search variable name (mood, skill, affinity...)",
    loadVarsList: "Load Named Variables",
    varListHint: "Click any variable below to select and edit it",
    secVarScanner: "Variable Snapshot Scanner (Find Hidden Stats)",
    scanTakeSnapshot: "1. Take / Reset Snapshot",
    scanSnapshotReady: "Snapshot ready. Perform an action in-game, then filter below (supports Next Scan).",
    scanCandidateCount: "Current candidates",
    scanChanged: "Changed",
    scanIncreased: "Increased (+)",
    scanDecreased: "Decreased (-)",
    scanUnchanged: "Unchanged",
    scanExactLabel: "Exact value filter (optional, e.g. 170 or 1)",
    scanExactBtn: "Filter by Exact Value",
    scanPinToActor: "Pin to Actor",
    scanEditVar: "Edit",
    scanResetToast: "Variable snapshot captured",
    scanNoSnapshot: "Take a snapshot first or enter an exact value to filter",
    secRunning: "Running Game (/proc)",
    noRunning: "No running RPG Maker MV/MZ game detected",
    rescanRunning: "Refresh Running Games",
    runningInjectedNeedRestart: "Injected (restart game once to connect)",
    runningNotInjected: "Not injected (inject & restart game)",
    secGames: "Folder Scan (Manual)",
    customPath: "Extra scan folder (optional, e.g. /home/deck/Games)",
    scanning: "Scanning...",
    scanFolders: "Scan Steam, Shortcuts & Custom Folders",
    scanHint: "Disk scanning is off by default. Click above to manage all installed games.",
    noGames: "No MV/MZ games found. Add a custom folder above for non-Steam games.",
    injectedDesc: "Injected (click to restore)",
    notInjectedDesc: "Not injected (click to inject)",
    btnUninject: "Uninject & Restore",
    btnInject: "Inject Bridge",
    injectSuccessToast: "Injected! Please restart the game to take effect.",
    uninjectSuccessToast: "Bridge removed & original plugins.js restored",
    secSettings: "Plugin Settings",
    language: "Language",
    confirmOk: "Proceed",
    confirmCancel: "Cancel",
    warnAllItemsTitle: "Add +10 to ALL items in this category?",
    warnAllItemsDesc: "This adds +10 of every entry (including hidden/key story items), which may spoil progression or break event triggers. Save your game first.",
    warnTeleportTitle: "Confirm Map Teleport?",
    warnTeleportDesc: "Teleporting may place you in locked story areas, black screens, or inside walls (enable No Clip if stuck). Save your game first.",
    warnForceSaveTitle: "Force Open Save Menu?",
    warnForceSaveDesc: "Saving during cutscenes or active events can softlock your save upon reload. Only use when you can move freely.",
    warnSwitchTitle: "Modify Game Switch?",
    warnSwitchDesc: "Changing internal switches can break main quest progression or skip events. Back up your save first.",
    warnVarTitle: "Modify Game Variable?",
    warnVarDesc: "Changing internal variables can cause unexpected values or broken story branches. Back up your save first.",
    warnBattleWinTitle: "Force Instant Battle Win?",
    warnBattleWinDesc: "Winning a scripted 'unwinnable' story battle may break event progression.",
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
  inBattle?: boolean;
  engine?: string;
  gameTitle?: string;
  bridgeVersion?: string;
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
  gameSpeed?: number;
  error?: string;
}

interface ActorData {
  id: number;
  name: string;
  level: number;
  exp: number;
  hp: number;
  mhp: number;
  mp: number;
  mmp: number;
  atk: number;
  def: number;
  mat: number;
  mdf: number;
  agi: number;
  luk: number;
  customProps?: { key: string; value: number }[];
}

interface CatalogItem {
  id: number;
  name: string;
  qty: number;
}

interface SkillEntry {
  id: number;
  name: string;
  mpCost: number;
  tpCost: number;
  learned: boolean;
  addedByTrait?: boolean;
}

interface MapEntry {
  id: number;
  name: string;
}

interface MapPreviewData {
  id: number;
  width: number;
  height: number;
  tilesFormat?: string;
  tiles: string;
  events: {
    id: number;
    name: string;
    x: number;
    y: number;
    isTransfer?: boolean;
    hasReward?: boolean;
    isHidden?: boolean;
    isClaimed?: boolean;
    rewards?: string[];
  }[];
}

const scanRunningGames = callable<[], { ok: boolean; games: GameEntry[] }>("scan_running_games");
const scanGames = callable<[customDirs?: string[]], { ok: boolean; games: GameEntry[] }>("scan_games");
const injectGame = callable<[gamePath: string], { ok: boolean; message?: string; error?: string }>("inject_game");
const uninjectGame = callable<[gamePath: string], { ok: boolean; message?: string; error?: string }>("uninject_game");
const getBridgeStatus = callable<[], BridgeStatus>("bridge_status");
const bridgeGet = callable<[endpoint: string], Record<string, unknown>>("bridge_get");
const sendBridgeAction = callable<[payload: Record<string, unknown>], Record<string, unknown>>("bridge_action");

function CustomItemQtyModal({
  title,
  label,
  itemName,
  initialQty,
  okText,
  cancelText,
  onConfirm,
  closeModal,
}: {
  title: string;
  label: string;
  itemName: string;
  initialQty: number;
  okText: string;
  cancelText: string;
  onConfirm: (targetQty: number) => void;
  closeModal?: () => void;
}) {
  const [val, setVal] = useState(String(initialQty));
  return (
    <ConfirmModal
      strTitle={`${title}: ${itemName}`}
      strOKButtonText={okText}
      strCancelButtonText={cancelText}
      closeModal={closeModal}
      onOK={() => {
        const parsed = Math.max(0, Math.trunc(Number(val || 0)));
        if (Number.isFinite(parsed)) {
          onConfirm(parsed);
        }
      }}
    >
      <TextField
        label={label}
        value={val}
        onChange={(e) => setVal(e.target.value)}
      />
    </ConfirmModal>
  );
}

function MapPreviewCanvas({
  data,
  maxWidth,
  maxHeight,
  forcedTileSize,
  scrollable,
  scrollRef,
  onPinchZoom,
  playerX,
  playerY,
  targetX,
  targetY,
  legendLabels,
  onPick,
  onDoublePick,
}: {
  data: MapPreviewData;
  maxWidth: number;
  maxHeight: number;
  forcedTileSize?: number;
  scrollable?: boolean;
  scrollRef?: React.RefObject<HTMLDivElement>;
  onPinchZoom?: (nextTileSize: number, focusTileX: number, focusTileY: number) => void;
  playerX?: number;
  playerY?: number;
  targetX: number;
  targetY: number;
  legendLabels?: {
    floor: string;
    wall: string;
    door: string;
    event: string;
    reward: string;
    claimed: string;
    hiddenBadge: string;
    claimedBadge: string;
    player: string;
    target: string;
    eventPrefix: string;
  };
  onPick: (x: number, y: number) => void;
  onDoublePick?: (x: number, y: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const internalScrollRef = useRef<HTMLDivElement | null>(null);
  const activeScrollRef = scrollRef || internalScrollRef;
  const lastTapRef = useRef<{ x: number; y: number; time: number }>({ x: -1, y: -1, time: 0 });
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
    moved: boolean;
  }>({ active: false, startX: 0, startY: 0, scrollLeft: 0, scrollTop: 0, moved: false });
  const pinchRef = useRef<{
    active: boolean;
    startDist: number;
    startTileSize: number;
    focusTileX: number;
    focusTileY: number;
  }>({ active: false, startDist: 0, startTileSize: 4, focusTileX: 0, focusTileY: 0 });
  const tileSizeRef = useRef<number>(4);
  const onPinchZoomRef = useRef(onPinchZoom);
  onPinchZoomRef.current = onPinchZoom;

  const autoTileSize = Math.max(
    2,
    Math.min(20, Math.floor(Math.min(maxWidth / Math.max(1, data.width), maxHeight / Math.max(1, data.height))))
  );
  const tileSize = forcedTileSize ? Math.max(2, Math.min(28, Math.round(forcedTileSize))) : autoTileSize;
  tileSizeRef.current = tileSize;
  const canvasW = Math.max(1, data.width * tileSize);
  const canvasH = Math.max(1, data.height * tileSize);

  useEffect(() => {
    if (!scrollable) return;
    const el = activeScrollRef.current;
    if (!el) return;

    const getTouchDist = (t0: Touch, t1: Touch) =>
      Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2 && onPinchZoomRef.current) {
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = getTouchDist(t0, t1);
        const rect = el.getBoundingClientRect();
        const midX = (t0.clientX + t1.clientX) / 2 - rect.left;
        const midY = (t0.clientY + t1.clientY) / 2 - rect.top;
        const curTs = Math.max(1, tileSizeRef.current);
        pinchRef.current = {
          active: true,
          startDist: Math.max(10, dist),
          startTileSize: curTs,
          focusTileX: (el.scrollLeft + midX - 8) / curTs,
          focusTileY: (el.scrollTop + midY - 8) / curTs,
        };
        dragRef.current.moved = true;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchRef.current.active && onPinchZoomRef.current) {
        e.preventDefault();
        const dist = getTouchDist(e.touches[0], e.touches[1]);
        const scale = dist / pinchRef.current.startDist;
        const nextTs = Math.round(pinchRef.current.startTileSize * scale);
        onPinchZoomRef.current(nextTs, pinchRef.current.focusTileX, pinchRef.current.focusTileY);
        dragRef.current.moved = true;
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2 && pinchRef.current.active) {
        pinchRef.current.active = false;
        dragRef.current.moved = true;
      }
    };

    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd, { passive: true });
    el.addEventListener("touchcancel", onTouchEnd, { passive: true });
    return () => {
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [scrollable, activeScrollRef]);

  const eventAtTarget = useMemo(
    () => data.events.find((ev) => ev.x === targetX && ev.y === targetY),
    [data.events, targetX, targetY]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Dark slate background (walls / impassable / void)
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(0, 0, canvasW, canvasH);

    const isHex4 = data.tilesFormat === "hex4";

    // Draw walkable floor tiles in clear light grey
    ctx.fillStyle = "#cbd5e1";
    for (let y = 0; y < data.height; y++) {
      for (let x = 0; x < data.width; x++) {
        const ch = data.tiles[y * data.width + x] || "f";
        const walkable = isHex4 ? ch !== "f" : ch === "1";
        if (walkable) {
          ctx.fillRect(x * tileSize, y * tileSize, tileSize, tileSize);
        }
      }
    }

    // Subtle grid lines when tiles are large enough
    if (tileSize >= 7) {
      ctx.strokeStyle = "rgba(15, 23, 42, 0.22)";
      ctx.lineWidth = 1;
      for (let x = 0; x <= data.width; x++) {
        ctx.beginPath();
        ctx.moveTo(x * tileSize + 0.5, 0);
        ctx.lineTo(x * tileSize + 0.5, canvasH);
        ctx.stroke();
      }
      for (let y = 0; y <= data.height; y++) {
        ctx.beginPath();
        ctx.moveTo(0, y * tileSize + 0.5);
        ctx.lineTo(canvasW, y * tileSize + 0.5);
        ctx.stroke();
      }
    }

    // Draw impassable edges (if either adjacent cell blocks the shared border, RPG Maker blocks both ways)
    if (isHex4) {
      const getMask = (gx: number, gy: number): number => {
        if (gx < 0 || gx >= data.width || gy < 0 || gy >= data.height) return 0x0f;
        const m = parseInt(data.tiles[gy * data.width + gx] || "f", 16);
        return Number.isNaN(m) ? 0x0f : m;
      };

      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = Math.max(2, Math.round(tileSize * 0.24));
      ctx.lineCap = "square";
      ctx.beginPath();

      for (let y = 0; y < data.height; y++) {
        for (let x = 0; x < data.width; x++) {
          const m = getMask(x, y);
          const x0 = x * tileSize;
          const y0 = y * tileSize;
          const x1 = x0 + tileSize;
          const y1 = y0 + tileSize;

          // Horizontal border between (x, y) and (x, y+1)
          if (y + 1 < data.height) {
            const mBelow = getMask(x, y + 1);
            if (!(m === 0x0f && mBelow === 0x0f)) {
              if ((m & 0x1) !== 0 || (mBelow & 0x8) !== 0) {
                ctx.moveTo(x0, y1);
                ctx.lineTo(x1, y1);
              }
            }
          }

          // Vertical border between (x, y) and (x+1, y)
          if (x + 1 < data.width) {
            const mRight = getMask(x + 1, y);
            if (!(m === 0x0f && mRight === 0x0f)) {
              if ((m & 0x4) !== 0 || (mRight & 0x2) !== 0) {
                ctx.moveTo(x1, y0);
                ctx.lineTo(x1, y1);
              }
            }
          }
        }
      }
      ctx.stroke();
    }

    // Draw events in priority order: claimed loot (dimmed) -> normal -> doors -> unclaimed loot/hidden (bright purple)
    const drawEv = (ev: MapPreviewData["events"][number], color: string, isHiddenUnclaimed = false) => {
      const pad = tileSize >= 6 ? 1 : 0;
      const sz = Math.max(2, tileSize - pad * 2);
      ctx.fillStyle = color;
      ctx.fillRect(ev.x * tileSize + pad, ev.y * tileSize + pad, sz, sz);
      if (isHiddenUnclaimed && tileSize >= 6) {
        ctx.strokeStyle = "#f5d0fe";
        ctx.lineWidth = 1;
        ctx.strokeRect(ev.x * tileSize + pad + 0.5, ev.y * tileSize + pad + 0.5, Math.max(1, sz - 1), Math.max(1, sz - 1));
      }
    };
    data.events.forEach((ev) => {
      if (ev.hasReward && ev.isClaimed) drawEv(ev, "#5b4675");
    });
    data.events.forEach((ev) => {
      if (!ev.hasReward && !ev.isTransfer) drawEv(ev, "#facc15");
    });
    data.events.forEach((ev) => {
      if (!ev.hasReward && ev.isTransfer) drawEv(ev, "#38bdf8");
    });
    data.events.forEach((ev) => {
      if (ev.hasReward && !ev.isClaimed) drawEv(ev, "#c084fc", Boolean(ev.isHidden));
    });

    // Current player position (bright green circle with white border)
    if (playerX !== undefined && playerY !== undefined) {
      const cx = playerX * tileSize + tileSize / 2;
      const cy = playerY * tileSize + tileSize / 2;
      const r = Math.max(2.5, tileSize * 0.42);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = "#4ade80";
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Selected target crosshair + red box
    if (targetX >= 0 && targetX < data.width && targetY >= 0 && targetY < data.height) {
      const tx = targetX * tileSize;
      const ty = targetY * tileSize;
      ctx.strokeStyle = "#f87171";
      ctx.lineWidth = Math.max(2, Math.floor(tileSize / 3));
      ctx.strokeRect(tx + 1, ty + 1, Math.max(2, tileSize - 2), Math.max(2, tileSize - 2));
    }
  }, [data, tileSize, canvasW, canvasH, playerX, playerY, targetX, targetY]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.stopPropagation();
    if (dragRef.current.moved) {
      dragRef.current.moved = false;
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;
    const gx = Math.max(0, Math.min(data.width - 1, Math.floor((clickX / rect.width) * data.width)));
    const gy = Math.max(0, Math.min(data.height - 1, Math.floor((clickY / rect.height) * data.height)));
    onPick(gx, gy);

    const now = Date.now();
    const prev = lastTapRef.current;
    if (onDoublePick && prev.x === gx && prev.y === gy && now - prev.time <= 650) {
      lastTapRef.current = { x: -1, y: -1, time: 0 };
      onDoublePick(gx, gy);
    } else {
      lastTapRef.current = { x: gx, y: gy, time: now };
    }
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!scrollable || !activeScrollRef.current) return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: activeScrollRef.current.scrollLeft,
      scrollTop: activeScrollRef.current.scrollTop,
      moved: false,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!scrollable || !dragRef.current.active || !activeScrollRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
      dragRef.current.moved = true;
      activeScrollRef.current.scrollLeft = dragRef.current.scrollLeft - dx;
      activeScrollRef.current.scrollTop = dragRef.current.scrollTop - dy;
    }
  };

  const handleMouseUp = () => {
    dragRef.current.active = false;
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!scrollable || e.touches.length === 0) return;
    const t0 = e.touches[0];
    dragRef.current = {
      active: false,
      startX: t0.clientX,
      startY: t0.clientY,
      scrollLeft: 0,
      scrollTop: 0,
      moved: false,
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!scrollable || e.touches.length === 0) return;
    const t0 = e.touches[0];
    if (Math.abs(t0.clientX - dragRef.current.startX) > 8 || Math.abs(t0.clientY - dragRef.current.startY) > 8) {
      dragRef.current.moved = true;
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "5px", width: "100%" }}>
      {scrollable ? (
        <div
          ref={activeScrollRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          style={{
            width: `${maxWidth}px`,
            maxWidth: "100%",
            height: `${maxHeight}px`,
            maxHeight: "68vh",
            overflow: "auto",
            border: "1px solid #475569",
            borderRadius: "6px",
            background: "#0f172a",
            WebkitOverflowScrolling: "touch",
            touchAction: "pan-x pan-y",
          }}
        >
          <div
            style={{
              width: "max-content",
              minWidth: "100%",
              height: "max-content",
              minHeight: "100%",
              display: "flex",
              padding: "8px",
              boxSizing: "border-box",
            }}
          >
            <canvas
              ref={canvasRef}
              width={canvasW}
              height={canvasH}
              onClick={handleClick}
              style={{
                width: `${canvasW}px`,
                height: `${canvasH}px`,
                margin: "auto",
                flexShrink: 0,
                cursor: "crosshair",
                imageRendering: "pixelated",
              }}
            />
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", justifyContent: "center", width: "100%", overflow: "auto" }}>
          <canvas
            ref={canvasRef}
            width={canvasW}
            height={canvasH}
            onClick={handleClick}
            style={{
              width: `${canvasW}px`,
              height: `${canvasH}px`,
              maxWidth: "100%",
              border: "1px solid #475569",
              borderRadius: "6px",
              cursor: "crosshair",
              imageRendering: "pixelated",
            }}
          />
        </div>
      )}
      {eventAtTarget && (
        <div
          style={{
            fontSize: "11px",
            color: eventAtTarget.hasReward
              ? eventAtTarget.isClaimed
                ? "#9f8bb8"
                : "#d8b4fe"
              : eventAtTarget.isTransfer
              ? "#38bdf8"
              : "#facc15",
            fontWeight: 600,
            textAlign: "center",
          }}
        >
          {eventAtTarget.hasReward ? "🎁 " : ""}
          {eventAtTarget.isHidden ? `[${legendLabels?.hiddenBadge || "Hidden"}] ` : ""}
          {legendLabels?.eventPrefix || "Event"} #{eventAtTarget.id}: {eventAtTarget.name || "(Unnamed)"}
          {eventAtTarget.hasReward && eventAtTarget.rewards && eventAtTarget.rewards.length > 0
            ? ` → ${eventAtTarget.rewards.join(", ")}`
            : ""}
          {eventAtTarget.hasReward && eventAtTarget.isClaimed
            ? ` (${legendLabels?.claimedBadge || "Claimed"})`
            : ""}{" "}
          ({targetX}, {targetY})
        </div>
      )}
      {legendLabels && (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "center",
            gap: "6px",
            fontSize: "10px",
            color: "#cbd5e1",
          }}
        >
          <span><span style={{ color: "#cbd5e1" }}>■</span> {legendLabels.floor}</span>
          <span><span style={{ color: "#1e293b", textShadow: "0 0 1px #94a3b8" }}>■</span> {legendLabels.wall}</span>
          <span><span style={{ color: "#38bdf8" }}>■</span> {legendLabels.door}</span>
          <span><span style={{ color: "#facc15" }}>■</span> {legendLabels.event}</span>
          <span><span style={{ color: "#c084fc" }}>■</span> {legendLabels.reward}</span>
          <span><span style={{ color: "#5b4675" }}>■</span> {legendLabels.claimed}</span>
          <span><span style={{ color: "#4ade80" }}>●</span> {legendLabels.player}</span>
          <span><span style={{ color: "#f87171" }}>□</span> {legendLabels.target}</span>
        </div>
      )}
    </div>
  );
}

function ExpandedMapModal({
  title,
  hint,
  padHint,
  teleportText,
  closeText,
  fitText,
  centerPlayerText,
  centerTargetText,
  legendLabels,
  data,
  playerX,
  playerY,
  initialX,
  initialY,
  fastTeleport,
  onPick,
  onTeleport,
  closeModal,
}: {
  title: string;
  hint: string;
  padHint: string;
  teleportText: string;
  closeText: string;
  fitText: string;
  centerPlayerText: string;
  centerTargetText: string;
  legendLabels: {
    floor: string;
    wall: string;
    door: string;
    event: string;
    reward: string;
    claimed: string;
    hiddenBadge: string;
    claimedBadge: string;
    player: string;
    target: string;
    eventPrefix: string;
  };
  data: MapPreviewData;
  playerX?: number;
  playerY?: number;
  initialX: number;
  initialY: number;
  fastTeleport?: boolean;
  onPick: (x: number, y: number) => void;
  onTeleport: (x: number, y: number) => void;
  closeModal?: () => void;
}) {
  const VIEWPORT_W = 920;
  const VIEWPORT_H = 500;
  const fitTileSize = Math.max(
    2,
    Math.min(20, Math.floor(Math.min(VIEWPORT_W / Math.max(1, data.width), VIEWPORT_H / Math.max(1, data.height))))
  );
  const [selX, setSelX] = useState(initialX);
  const [selY, setSelY] = useState(initialY);
  const [tileSize, setTileSize] = useState(fitTileSize);
  const [mapFocused, setMapFocused] = useState(true);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const mapFocusRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      mapFocusRef.current?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, []);

  const centerOnTile = useCallback((tx: number, ty: number, ts: number) => {
    requestAnimationFrame(() => {
      const el = scrollRef.current;
      if (!el) return;
      const targetLeft = Math.max(0, 8 + tx * ts + ts / 2 - el.clientWidth / 2);
      const targetTop = Math.max(0, 8 + ty * ts + ts / 2 - el.clientHeight / 2);
      el.scrollLeft = targetLeft;
      el.scrollTop = targetTop;
    });
  }, []);

  const ensureTileVisible = useCallback((tx: number, ty: number, ts: number) => {
    const el = scrollRef.current;
    if (!el) return;
    const px = 8 + tx * ts;
    const py = 8 + ty * ts;
    const margin = Math.max(ts * 2, 40);
    if (px < el.scrollLeft + margin) {
      el.scrollLeft = Math.max(0, px - margin);
    } else if (px + ts > el.scrollLeft + el.clientWidth - margin) {
      el.scrollLeft = px + ts - el.clientWidth + margin;
    }
    if (py < el.scrollTop + margin) {
      el.scrollTop = Math.max(0, py - margin);
    } else if (py + ts > el.scrollTop + el.clientHeight - margin) {
      el.scrollTop = py + ts - el.clientHeight + margin;
    }
  }, []);

  const moveCursor = (dx: number, dy: number) => {
    const nx = Math.max(0, Math.min(data.width - 1, selX + dx));
    const ny = Math.max(0, Math.min(data.height - 1, selY + dy));
    if (nx === selX && ny === selY) return;
    setSelX(nx);
    setSelY(ny);
    onPick(nx, ny);
    ensureTileVisible(nx, ny, tileSize);
  };

  const applyZoom = (nextTs: number, overrideFocusX?: number, overrideFocusY?: number) => {
    const clamped = Math.max(fitTileSize, Math.min(28, nextTs));
    if (clamped === tileSize) return;
    const el = scrollRef.current;
    let focusX = overrideFocusX !== undefined ? overrideFocusX : selX;
    let focusY = overrideFocusY !== undefined ? overrideFocusY : selY;
    if (overrideFocusX === undefined && el && tileSize > fitTileSize) {
      focusX = (el.scrollLeft + el.clientWidth / 2 - 8) / tileSize;
      focusY = (el.scrollTop + el.clientHeight / 2 - 8) / tileSize;
    }
    setTileSize(clamped);
    if (clamped > fitTileSize) {
      centerOnTile(focusX, focusY, clamped);
    }
  };

  const hasPlayer = playerX !== undefined && playerY !== undefined;
  const zoomPct = Math.round((tileSize / Math.max(1, fitTileSize)) * 100);

  return (
    <ModalRoot closeModal={closeModal} bAllowFullSize={true}>
      <Focusable
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "6px",
          alignItems: "center",
          width: "100%",
          padding: "2px 0 0",
        }}
        onButtonDown={(e: any) => {
          const btn = e?.detail?.button;
          if (btn === GamepadButton.BUMPER_LEFT) {
            e.preventDefault?.();
            e.stopPropagation?.();
            applyZoom(tileSize <= 10 ? tileSize - 2 : Math.round(tileSize / 1.35));
          } else if (btn === GamepadButton.BUMPER_RIGHT) {
            e.preventDefault?.();
            e.stopPropagation?.();
            applyZoom(Math.max(tileSize + 3, Math.round(tileSize * 1.4)));
          } else if (btn === GamepadButton.SECONDARY) {
            e.preventDefault?.();
            e.stopPropagation?.();
            centerOnTile(hasPlayer ? (playerX as number) : selX, hasPlayer ? (playerY as number) : selY, tileSize);
          }
        }}
      >
        <div
          style={{
            fontSize: "13px",
            fontWeight: 700,
            color: "#fff",
            width: "100%",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {title} (#{data.id} · {data.width}x{data.height})
          </span>
          <span style={{ fontSize: "12px", fontWeight: 600, color: "#80d4ff", flexShrink: 0, marginLeft: "8px" }}>
            ({selX}, {selY})
          </span>
        </div>
        <Focusable
          style={{
            display: "grid",
            gridTemplateColumns: "40px 1.1fr 40px 1fr 1.2fr 0.85fr",
            gap: "6px",
            width: "100%",
            alignItems: "center",
          }}
          flow-children="horizontal"
        >
          <DialogButton
            style={{ minWidth: 0, padding: "5px 2px", fontSize: "14px", fontWeight: 700 }}
            disabled={tileSize <= fitTileSize}
            onClick={() =>
              applyZoom(tileSize <= 10 ? tileSize - 2 : Math.round(tileSize / 1.35))
            }
          >
            －
          </DialogButton>
          <DialogButton
            style={{ minWidth: 0, padding: "5px 4px", fontSize: "11px" }}
            onClick={() => applyZoom(fitTileSize)}
          >
            {fitText} ({zoomPct}%)
          </DialogButton>
          <DialogButton
            style={{ minWidth: 0, padding: "5px 2px", fontSize: "14px", fontWeight: 700 }}
            disabled={tileSize >= 28}
            onClick={() =>
              applyZoom(Math.max(tileSize + 3, Math.round(tileSize * 1.4)))
            }
          >
            ＋
          </DialogButton>
          <DialogButton
            style={{ minWidth: 0, padding: "5px 4px", fontSize: "11px" }}
            onClick={() =>
              centerOnTile(hasPlayer ? (playerX as number) : selX, hasPlayer ? (playerY as number) : selY, tileSize)
            }
          >
            {hasPlayer ? centerPlayerText : centerTargetText}
          </DialogButton>
          <DialogButton
            style={{
              minWidth: 0,
              padding: "5px 4px",
              fontSize: "12px",
              fontWeight: 700,
              background: "#1a9fff",
              color: "#fff",
            }}
            onClick={() => {
              onTeleport(selX, selY);
              if (closeModal) closeModal();
            }}
          >
            {teleportText}
          </DialogButton>
          <DialogButton
            style={{ minWidth: 0, padding: "5px 4px", fontSize: "12px" }}
            onClick={() => {
              if (closeModal) closeModal();
            }}
          >
            {closeText}
          </DialogButton>
        </Focusable>
        <Focusable
          ref={mapFocusRef}
          tabIndex={0}
          onFocus={() => setMapFocused(true)}
          onBlur={() => setMapFocused(false)}
          onActivate={(e: any) => {
            e?.preventDefault?.();
            e?.stopPropagation?.();
            onTeleport(selX, selY);
            if (closeModal) closeModal();
          }}
          onGamepadDirection={(e: any) => {
            const btn = e?.detail?.button;
            if (btn === GamepadButton.DIR_UP) {
              e.preventDefault?.();
              e.stopPropagation?.();
              moveCursor(0, -1);
            } else if (btn === GamepadButton.DIR_DOWN) {
              e.preventDefault?.();
              e.stopPropagation?.();
              moveCursor(0, 1);
            } else if (btn === GamepadButton.DIR_LEFT) {
              e.preventDefault?.();
              e.stopPropagation?.();
              moveCursor(-1, 0);
            } else if (btn === GamepadButton.DIR_RIGHT) {
              e.preventDefault?.();
              e.stopPropagation?.();
              moveCursor(1, 0);
            }
          }}
          style={{
            width: "100%",
            outline: "none",
            borderRadius: "8px",
            boxShadow: mapFocused ? "0 0 0 2px #38bdf8" : "none",
            padding: "2px",
          }}
        >
          <MapPreviewCanvas
            data={data}
            maxWidth={VIEWPORT_W}
            maxHeight={VIEWPORT_H}
            forcedTileSize={tileSize}
            scrollable={true}
            scrollRef={scrollRef}
            onPinchZoom={(nextTs, fx, fy) => applyZoom(nextTs, fx, fy)}
            playerX={playerX}
            playerY={playerY}
            targetX={selX}
            targetY={selY}
            legendLabels={legendLabels}
            onPick={(x, y) => {
              setSelX(x);
              setSelY(y);
              onPick(x, y);
              mapFocusRef.current?.focus();
            }}
            onDoublePick={
              fastTeleport
                ? (x, y) => {
                    onTeleport(x, y);
                    if (closeModal) closeModal();
                  }
                : undefined
            }
          />
        </Focusable>
        <div style={{ fontSize: "10px", color: "#94a3b8", textAlign: "center" }}>
          {padHint}
        </div>
      </Focusable>
    </ModalRoot>
  );
}

function PaginationBar({
  page,
  totalItems,
  pageSize,
  prevText,
  nextText,
  onChange,
}: {
  page: number;
  totalItems: number;
  pageSize: number;
  prevText: string;
  nextText: string;
  onChange: (nextPage: number) => void;
}) {
  const [jumping, setJumping] = useState(false);
  const [jumpInput, setJumpInput] = useState("");
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalPages <= 1) return null;
  const safePage = Math.max(0, Math.min(totalPages - 1, page));

  const commitJump = () => {
    const parsed = Math.trunc(Number(jumpInput.trim()));
    if (Number.isFinite(parsed) && parsed >= 1) {
      const clamped = Math.max(1, Math.min(totalPages, parsed));
      onChange(clamped - 1);
    }
    setJumping(false);
  };

  return (
    <>
      <PanelSectionRow>
        <Focusable
          style={{
            display: "grid",
            gridTemplateColumns: "1fr auto 1fr",
            gap: "6px",
            width: "100%",
            alignItems: "center",
          }}
          flow-children="horizontal"
        >
          <DialogButton
            disabled={safePage <= 0}
            style={{ minWidth: 0, padding: "5px 4px", fontSize: "11px" }}
            onClick={() => onChange(Math.max(0, safePage - 1))}
          >
            {prevText}
          </DialogButton>
          <DialogButton
            style={{ minWidth: "52px", padding: "5px 8px", fontSize: "11px", fontWeight: 700 }}
            onClick={() => {
              setJumpInput(String(safePage + 1));
              setJumping((v) => !v);
            }}
          >
            {safePage + 1} / {totalPages}
          </DialogButton>
          <DialogButton
            disabled={safePage >= totalPages - 1}
            style={{ minWidth: 0, padding: "5px 4px", fontSize: "11px" }}
            onClick={() => onChange(Math.min(totalPages - 1, safePage + 1))}
          >
            {nextText}
          </DialogButton>
        </Focusable>
      </PanelSectionRow>
      {jumping && (
        <PanelSectionRow>
          <Focusable
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 56px",
              gap: "6px",
              width: "100%",
              alignItems: "center",
            }}
            flow-children="horizontal"
          >
            <TextField
              value={jumpInput}
              onChange={(e) => setJumpInput(e.target.value)}
              onKeyDown={(e: any) => {
                if (e && e.key === "Enter") commitJump();
              }}
            />
            <DialogButton
              style={{ minWidth: 0, padding: "6px 4px", fontSize: "11px" }}
              onClick={commitJump}
            >
              GO
            </DialogButton>
          </Focusable>
        </PanelSectionRow>
      )}
    </>
  );
}

let persistedTab: TabKey = "quick";
let persistedActorId: number = 0;
let persistedMapId: number = 0;
let lastKnownPlayerMapId: number = 0;
let persistedTpMapId: number = 0;
let persistedTpX: string = "1";
let persistedTpY: string = "1";

function pickSmartDefaultTile(
  data: MapPreviewData,
  statusMapId?: number,
  statusX?: number,
  statusY?: number
): { x: number; y: number } {
  if (
    statusMapId &&
    data.id === statusMapId &&
    statusX !== undefined &&
    statusY !== undefined &&
    statusX >= 0 &&
    statusX < data.width &&
    statusY >= 0 &&
    statusY < data.height
  ) {
    return { x: statusX, y: statusY };
  }
  const door = data.events.find((ev) => ev.isTransfer && ev.x >= 0 && ev.x < data.width && ev.y >= 0 && ev.y < data.height);
  if (door) {
    return { x: door.x, y: door.y };
  }
  const isHex4 = data.tilesFormat === "hex4";
  const cx = Math.floor(data.width / 2);
  const cy = Math.floor(data.height / 2);
  let bestX = cx;
  let bestY = cy;
  let bestDist = Infinity;
  for (let y = 0; y < data.height; y++) {
    for (let x = 0; x < data.width; x++) {
      const ch = data.tiles[y * data.width + x] || "f";
      const walkable = isHex4 ? ch !== "f" : ch === "1";
      if (walkable) {
        const d = (x - cx) * (x - cx) + (y - cy) * (y - cy);
        if (d < bestDist) {
          bestDist = d;
          bestX = x;
          bestY = y;
        }
      }
    }
  }
  return { x: bestX, y: bestY };
}
let persistedPinSearch: string = "";
let persistedItemCategory: ItemCategory = "items";
let persistedItemSearch: string = "";
let persistedItemPage: number = 0;
let persistedMapSearch: string = "";
let persistedMapPage: number = 0;
let persistedVarSearch: string = "";
let persistedVarPage: number = 0;
let persistedSkillsOpen: boolean = false;
let persistedSkillSearch: string = "";
let persistedSkillFilter: "all" | "learned" = "all";
let persistedSkillPage: number = 0;

function Content() {
  const [langSetting, setLangSetting] = useState<LangSetting>(getInitialLangSetting);
  const [tab, setTabRaw] = useState<TabKey>(persistedTab);
  const setTab = useCallback((next: TabKey | ((prev: TabKey) => TabKey)) => {
    setTabRaw((prev) => {
      const resolved = typeof next === "function" ? next(prev) : next;
      persistedTab = resolved;
      return resolved;
    });
  }, []);
  const [status, setStatus] = useState<BridgeStatus>({ ok: false, connected: false });
  const [runningGames, setRunningGames] = useState<GameEntry[]>([]);
  const [games, setGames] = useState<GameEntry[]>([]);
  const [hasScannedFolders, setHasScannedFolders] = useState(false);
  const [loadingGames, setLoadingGames] = useState(false);
  const [customPath, setCustomPath] = useState("");

  // Quick tab state
  const [goldAmount, setGoldAmount] = useState("");
  const [goldInitialized, setGoldInitialized] = useState(false);

  // Party tab state
  const [party, setParty] = useState<ActorData[]>([]);
  const [selectedActorId, setSelectedActorIdRaw] = useState<number>(persistedActorId);
  const setSelectedActorId = useCallback((id: number) => {
    persistedActorId = id;
    setSelectedActorIdRaw(id);
  }, []);
  const [actorForm, setActorForm] = useState({
    level: "",
    exp: "",
    hp: "",
    mhp: "",
    mp: "",
    mmp: "",
    atk: "",
    def: "",
    mat: "",
    mdf: "",
    agi: "",
    luk: "",
  });
  const [customPropEdits, setCustomPropEdits] = useState<Record<string, string>>({});
  const [partyLayoutMap, setPartyLayoutMap] = useState<PartyLayoutMap>(loadPartyLayoutMap);
  const [editLayoutMode, setEditLayoutMode] = useState(false);
  const [pinnedEdits, setPinnedEdits] = useState<Record<number, string>>({});
  const [pinSearch, setPinSearchRaw] = useState(persistedPinSearch);
  const setPinSearch = useCallback((v: string) => {
    persistedPinSearch = v;
    setPinSearchRaw(v);
  }, []);
  const [valueSearchResults, setValueSearchResults] = useState<{ id: number; name: string; value: unknown }[] | null>(null);
  const [skillsOpen, setSkillsOpenRaw] = useState<boolean>(persistedSkillsOpen);
  const setSkillsOpen = useCallback((v: boolean) => {
    persistedSkillsOpen = v;
    setSkillsOpenRaw(v);
  }, []);
  const [actorSkills, setActorSkills] = useState<SkillEntry[]>([]);
  const [skillSearch, setSkillSearchRaw] = useState(persistedSkillSearch);
  const setSkillSearch = useCallback((v: string) => {
    persistedSkillSearch = v;
    setSkillSearchRaw(v);
  }, []);
  const [skillFilter, setSkillFilterRaw] = useState<"all" | "learned">(persistedSkillFilter);
  const setSkillFilter = useCallback((v: "all" | "learned") => {
    persistedSkillFilter = v;
    setSkillFilterRaw(v);
  }, []);
  const [skillPage, setSkillPageRaw] = useState(persistedSkillPage);
  const setSkillPage = useCallback((v: number) => {
    persistedSkillPage = v;
    setSkillPageRaw(v);
  }, []);

  // Items tab state
  const [itemCategory, setItemCategoryRaw] = useState<ItemCategory>(persistedItemCategory);
  const setItemCategory = useCallback((v: ItemCategory) => {
    persistedItemCategory = v;
    setItemCategoryRaw(v);
  }, []);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [itemSearch, setItemSearchRaw] = useState(persistedItemSearch);
  const setItemSearch = useCallback((v: string) => {
    persistedItemSearch = v;
    setItemSearchRaw(v);
  }, []);
  const [itemPage, setItemPageRaw] = useState(persistedItemPage);
  const setItemPage = useCallback((v: number) => {
    persistedItemPage = v;
    setItemPageRaw(v);
  }, []);

  // Map & Vars tab state
  const [maps, setMaps] = useState<MapEntry[]>([]);
  const [mapSearch, setMapSearchRaw] = useState(persistedMapSearch);
  const setMapSearch = useCallback((v: string) => {
    persistedMapSearch = v;
    setMapSearchRaw(v);
  }, []);
  const [mapPage, setMapPageRaw] = useState(persistedMapPage);
  const setMapPage = useCallback((v: number) => {
    persistedMapPage = v;
    setMapPageRaw(v);
  }, []);
  const [selectedMapId, setSelectedMapIdRaw] = useState<number>(persistedMapId);
  const setSelectedMapId = useCallback((id: number) => {
    persistedMapId = id;
    setSelectedMapIdRaw(id);
  }, []);
  const [mapPreview, setMapPreview] = useState<MapPreviewData | null>(null);
  const [miniPadActive, setMiniPadActive] = useState(false);
  const [miniPadFocused, setMiniPadFocused] = useState(false);
  const [tpX, setTpXRaw] = useState(persistedTpX);
  const [tpY, setTpYRaw] = useState(persistedTpY);
  const [fastTeleport, setFastTeleport] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_FAST_TP_KEY) === "1";
    } catch {
      return false;
    }
  });
  const handleToggleFastTeleport = (checked: boolean) => {
    setFastTeleport(checked);
    try {
      localStorage.setItem(STORAGE_FAST_TP_KEY, checked ? "1" : "0");
    } catch {
      // ignore storage errors
    }
  };
  const executeTeleport = (mapId: number, x: number, y: number, skipConfirm = false) => {
    const doTp = () =>
      runAction({ type: "teleport", mapId, x, y }, `Teleport -> #${mapId} (${x}, ${y})`);
    if (skipConfirm || fastTeleport) {
      doTp();
    } else {
      confirmDangerous(t.warnTeleportTitle, t.warnTeleportDesc, doTp);
    }
  };
  const setTpX = useCallback((v: string) => {
    persistedTpX = v;
    setTpXRaw(v);
  }, []);
  const setTpY = useCallback((v: string) => {
    persistedTpY = v;
    setTpYRaw(v);
  }, []);
  const [restartArmed, setRestartArmed] = useState(false);
  const restartTimerRef = useRef<number | null>(null);
  const [switchId, setSwitchId] = useState("1");
  const [switchInfo, setSwitchInfo] = useState<{ name: string; value: boolean } | null>(null);
  const [varId, setVarId] = useState("1");
  const [varInfo, setVarInfo] = useState<{ name: string; value: unknown } | null>(null);
  const [varVal, setVarVal] = useState("0");
  const [variablesList, setVariablesList] = useState<{ id: number; name: string; value: unknown }[]>([]);
  const [varSearch, setVarSearchRaw] = useState(persistedVarSearch);
  const setVarSearch = useCallback((v: string) => {
    persistedVarSearch = v;
    setVarSearchRaw(v);
  }, []);
  const [varPage, setVarPageRaw] = useState(persistedVarPage);
  const setVarPage = useCallback((v: number) => {
    persistedVarPage = v;
    setVarPageRaw(v);
  }, []);
  const [scanBaseline, setScanBaseline] = useState<Record<number, { name: string; value: unknown }> | null>(null);
  const [scanCandidates, setScanCandidates] = useState<{ id: number; name: string; prev: unknown; curr: unknown }[] | null>(null);
  const [scanExactVal, setScanExactVal] = useState("");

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

  const confirmDangerous = (title: string, description: string, onConfirm: () => void) => {
    showModal(
      <ConfirmModal
        strTitle={title}
        strDescription={description}
        strOKButtonText={t.confirmOk}
        strCancelButtonText={t.confirmCancel}
        onOK={onConfirm}
      />
    );
  };

  const refreshStatusAndRunning = useCallback(async () => {
    try {
      const [statusRes, runningRes] = await Promise.all([getBridgeStatus(), scanRunningGames()]);
      setStatus(statusRes);
      if (statusRes.inGame && statusRes.gold !== undefined) {
        setGoldInitialized((prev) => {
          if (!prev) {
            setGoldAmount(String(statusRes.gold));
            return true;
          }
          return prev;
        });
      } else if (!statusRes.inGame) {
        setGoldInitialized(false);
      }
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

  const loadParty = useCallback(async () => {
    const res = await bridgeGet("/party");
    if (res.ok && Array.isArray(res.members)) {
      const list = res.members as ActorData[];
      setParty(list);
      if (list.length > 0) {
        const target = list.find((a) => a.id === selectedActorId) || list[0];
        setSelectedActorId(target.id);
        setActorForm({
          level: String(target.level),
          exp: String(target.exp),
          hp: String(target.hp),
          mhp: String(target.mhp),
          mp: String(target.mp),
          mmp: String(target.mmp),
          atk: String(target.atk),
          def: String(target.def),
          mat: String(target.mat),
          mdf: String(target.mdf),
          agi: String(target.agi),
          luk: String(target.luk),
        });
        const propMap: Record<string, string> = {};
        (target.customProps || []).forEach((p) => {
          propMap[p.key] = String(p.value);
        });
        setCustomPropEdits(propMap);
      }
    }
  }, [selectedActorId]);

  const loadCatalog = useCallback(async (cat: ItemCategory) => {
    const res = await bridgeGet(`/catalog?type=${cat}`);
    if (res.ok && Array.isArray(res.items)) {
      setCatalog(res.items as CatalogItem[]);
    }
  }, []);

  const loadActorSkills = useCallback(async (actorId: number) => {
    if (!actorId) return;
    const res = await bridgeGet(`/skills?actorId=${actorId}`);
    if (res.ok && Array.isArray(res.skills)) {
      setActorSkills(res.skills as SkillEntry[]);
    }
  }, []);

  const loadMapPreview = useCallback(
    async (mid: number) => {
      const res = await bridgeGet(`/mapdata?id=${mid}`);
      if (res.ok && typeof res.width === "number" && typeof res.tiles === "string") {
        const preview = res as unknown as MapPreviewData;
        setMapPreview(preview);
        if (persistedTpMapId !== mid) {
          const best = pickSmartDefaultTile(preview, status.mapId, status.x, status.y);
          persistedTpMapId = mid;
          setTpX(String(best.x));
          setTpY(String(best.y));
        }
      } else {
        setMapPreview(null);
      }
    },
    [status.mapId, status.x, status.y, setTpX, setTpY]
  );

  const jumpToCurrentMap = useCallback(
    (mapList?: MapEntry[]) => {
      if (!status.mapId) return;
      const list = mapList || maps;
      setSelectedMapId(status.mapId);
      persistedTpMapId = status.mapId;
      if (status.x !== undefined) setTpX(String(status.x));
      if (status.y !== undefined) setTpY(String(status.y));
      setMapSearch("");
      loadMapPreview(status.mapId);
      const idx = list.findIndex((m) => m.id === status.mapId);
      if (idx >= 0) {
        setMapPage(Math.floor(idx / 15));
      }
    },
    [status.mapId, status.x, status.y, maps, setSelectedMapId, setTpX, setTpY, loadMapPreview]
  );

  const loadMaps = useCallback(async () => {
    const res = await bridgeGet("/maps");
    if (res.ok && Array.isArray(res.maps)) {
      const list = res.maps as MapEntry[];
      setMaps(list);
      let targetId = selectedMapId;
      if (targetId === 0 || !list.some((m) => m.id === targetId)) {
        if (status.mapId && list.some((m) => m.id === status.mapId)) {
          targetId = status.mapId;
          setSelectedMapId(targetId);
        } else if (list.length > 0) {
          targetId = list[0].id;
          setSelectedMapId(targetId);
        }
      }
      if (targetId > 0) {
        loadMapPreview(targetId);
        if (!persistedMapSearch.trim()) {
          const idx = list.findIndex((m) => m.id === targetId);
          if (idx >= 0) {
            setMapPage(Math.floor(idx / 15));
          }
        }
      }
    }
  }, [selectedMapId, setSelectedMapId, status.mapId, loadMapPreview]);

  const loadVariablesList = useCallback(async () => {
    const res = await bridgeGet("/variables");
    if (res.ok && Array.isArray(res.items)) {
      setVariablesList(res.items as { id: number; name: string; value: unknown }[]);
    }
  }, []);

  const searchVariablesByValue = useCallback(async (valStr: string) => {
    const trimmed = valStr.trim();
    if (!trimmed) {
      setValueSearchResults(null);
      return;
    }
    const res = await bridgeGet(`/variables?value=${encodeURIComponent(trimmed)}`);
    if (res.ok && Array.isArray(res.items)) {
      setValueSearchResults(res.items as { id: number; name: string; value: unknown }[]);
    }
  }, []);

  const takeVariableSnapshot = useCallback(async () => {
    const res = await bridgeGet("/variables?all=1");
    if (res.ok && Array.isArray(res.items)) {
      const map: Record<number, { name: string; value: unknown }> = {};
      (res.items as { id: number; name: string; value: unknown }[]).forEach((v) => {
        map[v.id] = { name: v.name, value: v.value };
      });
      setScanBaseline(map);
      setScanCandidates(null);
      toaster.toast({
        title: "RPGM Bridge",
        body: `${t.scanResetToast} (${Object.keys(map).length})`,
      });
    }
  }, [t.scanResetToast]);

  const filterVariableSnapshot = useCallback(
    async (mode: "changed" | "increased" | "decreased" | "unchanged" | "exact", exactStr?: string) => {
      const res = await bridgeGet("/variables?all=1");
      if (!res.ok || !Array.isArray(res.items)) return;

      const currentItems = res.items as { id: number; name: string; value: unknown }[];
      const currentMap: Record<number, { name: string; value: unknown }> = {};
      currentItems.forEach((v) => {
        currentMap[v.id] = { name: v.name, value: v.value };
      });

      if (mode !== "exact" && !scanBaseline) {
        toaster.toast({ title: "RPGM Bridge", body: t.scanNoSnapshot });
        return;
      }

      const poolIds: number[] =
        scanCandidates !== null
          ? scanCandidates.map((c) => c.id)
          : currentItems.map((v) => v.id);

      const nextList: { id: number; name: string; prev: unknown; curr: unknown }[] = [];
      const exactTrim = (exactStr || "").trim();

      poolIds.forEach((id) => {
        const currObj = currentMap[id];
        if (!currObj) return;
        const prevVal = scanBaseline && scanBaseline[id] ? scanBaseline[id].value : currObj.value;
        const currVal = currObj.value;
        let keep = false;

        if (mode === "exact") {
          keep = String(currVal) === exactTrim;
        } else if (mode === "changed") {
          keep = String(currVal) !== String(prevVal);
        } else if (mode === "unchanged") {
          keep = String(currVal) === String(prevVal);
        } else if (mode === "increased") {
          keep = typeof currVal === "number" && typeof prevVal === "number" && currVal > prevVal;
        } else if (mode === "decreased") {
          keep = typeof currVal === "number" && typeof prevVal === "number" && currVal < prevVal;
        }

        if (keep) {
          nextList.push({ id, name: currObj.name, prev: prevVal, curr: currVal });
        }
      });

      setScanBaseline(currentMap);
      setScanCandidates(nextList);
    },
    [scanBaseline, scanCandidates, t.scanNoSnapshot]
  );

  useEffect(() => {
    refreshStatusAndRunning();
    const timer = setInterval(refreshStatusAndRunning, 2500);
    return () => clearInterval(timer);
  }, [refreshStatusAndRunning]);

  useEffect(() => {
    if (!status.inGame) return;
    if (tab === "party") {
      loadParty();
      loadVariablesList();
    }
    if (tab === "items") loadCatalog(itemCategory);
    if (tab === "map") {
      if (maps.length === 0) loadMaps();
      const targetMid = selectedMapId > 0 ? selectedMapId : status.mapId || 0;
      if (targetMid > 0) {
        if (selectedMapId === 0) setSelectedMapId(targetMid);
        loadMapPreview(targetMid);
      }
    }
    if (tab === "vars") {
      if (variablesList.length === 0) loadVariablesList();
    }
  }, [tab, status.inGame, status.mapId, itemCategory, loadParty, loadCatalog, loadMaps, loadVariablesList, loadMapPreview, maps.length, variablesList.length, selectedMapId, setSelectedMapId]);

  // Auto-load actor skills when skill manager is expanded
  useEffect(() => {
    if (status.inGame && tab === "party" && skillsOpen && selectedActorId > 0) {
      loadActorSkills(selectedActorId);
    }
  }, [status.inGame, tab, skillsOpen, selectedActorId, loadActorSkills]);

  // Auto-follow when the player actually changes map in-game
  useEffect(() => {
    if (!status.inGame || !status.mapId) return;
    if (status.mapId !== lastKnownPlayerMapId) {
      lastKnownPlayerMapId = status.mapId;
      setSelectedMapId(status.mapId);
      persistedTpMapId = status.mapId;
      if (status.x !== undefined) setTpX(String(status.x));
      if (status.y !== undefined) setTpY(String(status.y));
      if (maps.length > 0 && !persistedMapSearch.trim()) {
        const idx = maps.findIndex((m) => m.id === status.mapId);
        if (idx >= 0) {
          setMapPage(Math.floor(idx / 15));
        }
      }
      if (tab === "map") {
        loadMapPreview(status.mapId);
      }
    }
  }, [status.inGame, status.mapId, status.x, status.y, maps, tab, setSelectedMapId, setTpX, setTpY, setMapPage, loadMapPreview]);

  const runAction = async (payload: Record<string, unknown>, toastBody?: string) => {
    const res = await sendBridgeAction(payload);
    if (res.ok) {
      if (toastBody) {
        toaster.toast({ title: "RPGM Bridge", body: toastBody });
      }
      await refreshStatusAndRunning();
      return res;
    } else {
      toaster.toast({
        title: t.actionFailed,
        body: String(res.error || t.gameNotReady),
      });
      return res;
    }
  };

  const handleToggleInject = async (game: GameEntry) => {
    const res = game.injected ? await uninjectGame(game.path) : await injectGame(game.path);
    if (res.ok) {
      toaster.toast({
        title: "RPGM Bridge",
        body: game.injected ? t.uninjectSuccessToast : t.injectSuccessToast,
      });
      await refreshStatusAndRunning();
      if (hasScannedFolders) {
        await refreshGames();
      }
    } else {
      toaster.toast({ title: t.opFailed, body: res.error || t.unknownError });
    }
  };

  const selectActorById = (id: number) => {
    setSelectedActorId(id);
    const target = party.find((a) => a.id === id);
    if (target) {
      setActorForm({
        level: String(target.level),
        exp: String(target.exp),
        hp: String(target.hp),
        mhp: String(target.mhp),
        mp: String(target.mp),
        mmp: String(target.mmp),
        atk: String(target.atk),
        def: String(target.def),
        mat: String(target.mat),
        mdf: String(target.mdf),
        agi: String(target.agi),
        luk: String(target.luk),
      });
      const propMap: Record<string, string> = {};
      (target.customProps || []).forEach((p) => {
        propMap[p.key] = String(p.value);
      });
      setCustomPropEdits(propMap);
    }
  };

  const gameStorageKey = status.gameTitle || "default_rpgm_game";
  const currentActor = party.find((a) => a.id === selectedActorId);
  const actorStorageKey = String(selectedActorId || 1);

  const currentLayout: LayoutField[] = useMemo(() => {
    const saved = partyLayoutMap[gameStorageKey]?.[actorStorageKey];
    let list: LayoutField[];
    if (saved && Array.isArray(saved) && saved.length > 0) {
      const existingBase = new Set(saved.filter((f) => f.kind === "base").map((f) => f.key));
      const missingBase: LayoutField[] = DEFAULT_BASE_FIELDS.filter((k) => !existingBase.has(k)).map((k) => ({
        kind: "base",
        key: k,
      }));
      list = missingBase.length > 0 ? [...saved, ...missingBase] : [...saved];
    } else {
      list = createDefaultLayout();
    }
    // Auto-merge detected customProps from the current actor
    const detectedProps = currentActor?.customProps || [];
    if (detectedProps.length > 0) {
      const existingProps = new Set(list.filter((f) => f.kind === "prop").map((f) => f.key));
      const missingProps: LayoutField[] = detectedProps
        .filter((p) => !existingProps.has(p.key))
        .map((p) => ({ kind: "prop", key: p.key }));
      if (missingProps.length > 0) {
        list = [...list, ...missingProps];
      }
    }
    return list;
  }, [partyLayoutMap, gameStorageKey, actorStorageKey, currentActor]);

  const updateCurrentLayout = (updater: (prev: LayoutField[]) => LayoutField[]) => {
    const nextList = updater(currentLayout);
    const nextMap: PartyLayoutMap = {
      ...partyLayoutMap,
      [gameStorageKey]: {
        ...(partyLayoutMap[gameStorageKey] || {}),
        [actorStorageKey]: nextList,
      },
    };
    setPartyLayoutMap(nextMap);
    savePartyLayoutMap(nextMap);
  };

  const currentPinnedIds: number[] = useMemo(
    () => currentLayout.filter((f) => f.kind === "var").map((f) => Number(f.key)),
    [currentLayout]
  );

  const addPinnedVar = (id: number) => {
    if (!Number.isFinite(id) || id < 1) return;
    if (currentPinnedIds.includes(id)) return;
    updateCurrentLayout((prev) => [...prev, { kind: "var", key: String(id) }]);
    toaster.toast({ title: "RPGM Bridge", body: `${t.pinnedAdded} (#${id})` });
  };

  const removePinnedVar = (id: number) => {
    updateCurrentLayout((prev) => prev.filter((f) => !(f.kind === "var" && f.key === String(id))));
    toaster.toast({ title: "RPGM Bridge", body: `${t.pinnedRemoved} (#${id})` });
  };

  const moveLayoutField = (kind: "base" | "var" | "prop", key: string, delta: -1 | 1) => {
    updateCurrentLayout((prev) => {
      const visibleIndices = prev
        .map((item, idx) => ({ item, idx }))
        .filter((x) => !x.item.hidden);
      const posInVisible = visibleIndices.findIndex(
        (x) => x.item.kind === kind && x.item.key === key
      );
      if (posInVisible < 0) return prev;
      const targetVisiblePos = posInVisible + delta;
      if (targetVisiblePos < 0 || targetVisiblePos >= visibleIndices.length) return prev;
      const idxA = visibleIndices[posInVisible].idx;
      const idxB = visibleIndices[targetVisiblePos].idx;
      const next = [...prev];
      const tmp = next[idxA];
      next[idxA] = next[idxB];
      next[idxB] = tmp;
      return next;
    });
  };

  const setLayoutFieldAlias = (kind: "base" | "var" | "prop", key: string, alias: string) => {
    updateCurrentLayout((prev) =>
      prev.map((f) => (f.kind === kind && f.key === key ? { ...f, alias: alias || undefined } : f))
    );
  };

  const setFieldHidden = (kind: "base" | "var" | "prop", key: string, hidden: boolean) => {
    updateCurrentLayout((prev) =>
      prev.map((f) => (f.kind === kind && f.key === key ? { ...f, hidden } : f))
    );
  };

  const restoreAllHiddenBaseFields = () => {
    updateCurrentLayout((prev) =>
      prev.map((f) => (f.kind === "base" || f.kind === "prop" ? { ...f, hidden: false } : f))
    );
  };

  const commitActorCustomProp = async (propKey: string, label: string) => {
    if (!currentActor) return;
    const found = (currentActor.customProps || []).find((p) => p.key === propKey);
    const original = found ? found.value : 0;
    const raw = (customPropEdits[propKey] ?? String(original)).trim();
    if (raw === "" || Number.isNaN(Number(raw))) {
      setCustomPropEdits((prev) => ({ ...prev, [propKey]: String(original) }));
      return;
    }
    const num = Number(raw);
    if (num === original) return;
    const res = await runAction(
      { type: "set_actor_prop", id: currentActor.id, key: propKey, value: num },
      `${label} -> ${num}`
    );
    if (res.ok) await loadParty();
    else setCustomPropEdits((prev) => ({ ...prev, [propKey]: String(original) }));
  };

  const handleTwoStepRestartGame = () => {
    if (!restartArmed) {
      setRestartArmed(true);
      if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = window.setTimeout(() => setRestartArmed(false), 5000);
      return;
    }
    setRestartArmed(false);
    if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current);

    const runningApp = (Router as any)?.MainRunningApp;
    const appId = runningApp?.appid;
    const steamApps = (window as any)?.SteamClient?.Apps;
    if (!appId || !steamApps || typeof steamApps.TerminateApp !== "function" || typeof steamApps.RunGame !== "function") {
      toaster.toast({ title: "RPGM Bridge", body: t.restartGameUnsupported });
      return;
    }
    toaster.toast({ title: "RPGM Bridge", body: t.restartGameToast });
    try {
      steamApps.TerminateApp(String(appId), false);
      window.setTimeout(() => {
        try {
          steamApps.RunGame(String(appId), "", -1, 100);
        } catch {
          // ignore relaunch error
        }
      }, 2200);
    } catch {
      toaster.toast({ title: "RPGM Bridge", body: t.restartGameUnsupported });
    }
  };

  const getBaseFieldDefaultLabel = (key: BaseFieldKey): string => {
    const map: Record<BaseFieldKey, string> = {
      level: t.level,
      exp: t.exp,
      hp: t.hp,
      mhp: t.mhp,
      mp: t.mp,
      mmp: t.mmp,
      atk: t.atk,
      def: t.def,
      mat: t.mat,
      mdf: t.mdf,
      agi: t.agi,
      luk: t.luk,
    };
    return map[key] || key;
  };

  const commitPinnedVar = async (vid: number, label: string) => {
    const found = variablesList.find((v) => v.id === vid);
    const originalStr = String(found?.value ?? 0);
    const raw = (pinnedEdits[vid] ?? originalStr).trim();
    if (raw === "") {
      setPinnedEdits((prev) => ({ ...prev, [vid]: originalStr }));
      return;
    }
    if (raw === originalStr) return;
    const parsed = Number.isNaN(Number(raw)) ? raw : Number(raw);
    const res = await runAction(
      { type: "set_variable", id: vid, value: parsed },
      `${label} -> ${raw}`
    );
    if (res.ok) {
      await loadVariablesList();
    } else {
      setPinnedEdits((prev) => ({ ...prev, [vid]: originalStr }));
    }
  };

  const filteredPinCandidates = useMemo(() => {
    const kw = normalizeSearchText(pinSearch.trim());
    return variablesList.filter((v) => {
      if (currentPinnedIds.includes(v.id)) return false;
      if (!kw) return true;
      return normalizeSearchText(v.name).includes(kw) || String(v.id) === pinSearch.trim();
    });
  }, [variablesList, pinSearch, currentPinnedIds]);

  const filteredItems = useMemo(() => {
    const kw = normalizeSearchText(itemSearch.trim());
    const list = kw
      ? catalog.filter((it) => normalizeSearchText(it.name).includes(kw) || String(it.id) === itemSearch.trim())
      : catalog;
    return list;
  }, [catalog, itemSearch]);

  const filteredVars = useMemo(() => {
    const kw = normalizeSearchText(varSearch.trim());
    return kw
      ? variablesList.filter((v) => normalizeSearchText(v.name).includes(kw) || String(v.id) === varSearch.trim())
      : variablesList;
  }, [variablesList, varSearch]);

  const filteredMaps = useMemo(() => {
    const kw = normalizeSearchText(mapSearch.trim());
    return kw
      ? maps.filter((m) => normalizeSearchText(m.name).includes(kw) || String(m.id) === mapSearch.trim())
      : maps;
  }, [maps, mapSearch]);

  const filteredSkills = useMemo(() => {
    const kw = normalizeSearchText(skillSearch.trim());
    return actorSkills.filter((sk) => {
      if (skillFilter === "learned" && !sk.learned && !sk.addedByTrait) return false;
      if (!kw) return true;
      return normalizeSearchText(sk.name).includes(kw) || String(sk.id) === skillSearch.trim();
    });
  }, [actorSkills, skillFilter, skillSearch]);

  const mapLegendLabels = useMemo(
    () => ({
      floor: t.mapLegendFloor,
      wall: t.mapLegendWall,
      door: t.mapLegendDoor,
      event: t.mapLegendEvent,
      reward: t.mapLegendReward,
      claimed: t.mapLegendClaimed,
      hiddenBadge: t.mapHiddenBadge,
      claimedBadge: t.mapClaimedBadge,
      player: t.mapLegendPlayer,
      target: t.mapLegendTarget,
      eventPrefix: t.mapEventAtPos,
    }),
    [t]
  );

  type ActorFieldKey = "level" | "exp" | "hp" | "mhp" | "mp" | "mmp" | "atk" | "def" | "mat" | "mdf" | "agi" | "luk";

  const commitActorField = async (field: ActorFieldKey) => {
    if (!currentActor) return;
    const raw = actorForm[field].trim();
    const original = currentActor[field];
    if (raw === "" || !/^-?\d+$/.test(raw)) {
      // Safeguard: restore original value if cleared or invalid
      setActorForm((prev) => ({ ...prev, [field]: String(original) }));
      return;
    }
    let parsed = Math.trunc(Number(raw));
    const minVal = field === "exp" || field === "mp" ? 0 : 1;
    if (parsed < minVal) parsed = minVal;
    if (parsed === original) {
      if (raw !== String(original)) {
        setActorForm((prev) => ({ ...prev, [field]: String(original) }));
      }
      return;
    }
    const res = await runAction(
      { type: "edit_actor", id: currentActor.id, [field]: parsed },
      `${currentActor.name} ${field.toUpperCase()} -> ${parsed}`
    );
    if (res.ok) {
      await loadParty();
    } else {
      setActorForm((prev) => ({ ...prev, [field]: String(original) }));
    }
  };

  const handleUpdateBridge = async (game: GameEntry) => {
    const res = await injectGame(game.path);
    if (res.ok) {
      toaster.toast({ title: "RPGM Bridge", body: t.injectSuccessToast });
      await refreshStatusAndRunning();
      if (hasScannedFolders) await refreshGames();
    } else {
      toaster.toast({ title: t.opFailed, body: res.error || t.unknownError });
    }
  };

  const hasInjectedRunningWaitingRestart =
    !status.connected && runningGames.some((g) => g.injected);
  const hasOutdatedBridge =
    Boolean(status.connected) && status.bridgeVersion !== EXPECTED_BRIDGE_VERSION;

  const tabItems: { key: TabKey; label: string }[] = [
    { key: "quick", label: t.tabQuick },
    { key: "party", label: t.tabParty },
    { key: "items", label: t.tabItems },
    { key: "map", label: t.tabMap },
    { key: "vars", label: t.tabVars },
    { key: "manage", label: t.tabManage },
  ];

  const tabBtnRefs = useRef<Partial<Record<TabKey, HTMLButtonElement | null>>>({});
  const lastTabSwitchRef = useRef<number>(0);

  const handleGamepadTabSwitch = (evt: any) => {
    const btn = evt && evt.detail ? evt.detail.button : undefined;
    if (btn !== GamepadButton.BUMPER_LEFT && btn !== GamepadButton.BUMPER_RIGHT) return;
    const activeTag = document.activeElement ? document.activeElement.tagName : "";
    if (activeTag === "INPUT" || activeTag === "TEXTAREA") return;

    const now = Date.now();
    if (now - lastTabSwitchRef.current < 200) {
      if (typeof evt.preventDefault === "function") evt.preventDefault();
      if (typeof evt.stopPropagation === "function") evt.stopPropagation();
      return;
    }
    lastTabSwitchRef.current = now;

    const keys: TabKey[] = ["quick", "party", "items", "map", "vars", "manage"];
    const idx = keys.indexOf(tab);
    const nextIdx =
      btn === GamepadButton.BUMPER_RIGHT
        ? (idx + 1) % keys.length
        : (idx - 1 + keys.length) % keys.length;
    const nextKey = keys[nextIdx];

    setTab(nextKey);
    const focusTarget = () => {
      const el = tabBtnRefs.current[nextKey];
      if (el && typeof el.focus === "function") {
        el.focus();
      }
    };
    focusTarget();
    requestAnimationFrame(focusTarget);

    if (typeof evt.preventDefault === "function") evt.preventDefault();
    if (typeof evt.stopPropagation === "function") evt.stopPropagation();
  };

  return (
    <Focusable onButtonDown={handleGamepadTabSwitch}>
      {/* 固定頂部：連線狀態 + 重啟提醒 + 五大分頁切換 */}
      <PanelSection>
        <PanelSectionRow>
          <div style={{ fontSize: "12px", lineHeight: 1.5, padding: "2px 0" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              {status.connected ? (
                status.inGame ? (
                  <span style={{ color: "#5ce65c", fontWeight: 600 }}>
                    {t.statusConnected} ({status.engine})
                  </span>
                ) : (
                  <span style={{ color: "#f5c542", fontWeight: 600 }}>{t.statusWaitingSave}</span>
                )
              ) : (
                <span style={{ color: "#aaa" }}>{t.statusDisconnected}</span>
              )}
              {status.inBattle && (
                <span
                  style={{
                    background: "#f5c542",
                    color: "#000",
                    padding: "1px 6px",
                    borderRadius: "4px",
                    fontWeight: 700,
                    fontSize: "11px",
                  }}
                >
                  {t.inBattleBadge}
                </span>
              )}
            </div>
            {status.inGame && (
              <div style={{ color: "#ccc", marginTop: "2px" }}>
                {t.gold}: {status.gold} ｜ {t.map}: #{status.mapId} ({status.x},{status.y})
              </div>
            )}
            {hasInjectedRunningWaitingRestart && (
              <div
                style={{
                  marginTop: "6px",
                  padding: "6px 8px",
                  borderRadius: "6px",
                  background: "rgba(245, 197, 66, 0.16)",
                  border: "1px solid #f5c542",
                  color: "#f5c542",
                  fontWeight: 600,
                }}
              >
                {t.bannerNeedRestart}
              </div>
            )}
            {hasOutdatedBridge && (
              <div
                style={{
                  marginTop: "6px",
                  padding: "6px 8px",
                  borderRadius: "6px",
                  background: "rgba(255, 120, 73, 0.18)",
                  border: "1px solid #ff7849",
                  color: "#ff9973",
                  fontWeight: 600,
                }}
              >
                {t.bannerOldBridge}
              </div>
            )}
          </div>
        </PanelSectionRow>

        {(hasInjectedRunningWaitingRestart || hasOutdatedBridge) && (
          <PanelSectionRow>
            <ButtonItem layout="below" onClick={handleTwoStepRestartGame}>
              <span style={{ color: restartArmed ? "#ff7875" : undefined }}>
                {restartArmed ? t.btnRestartGameConfirm : t.btnRestartGame}
              </span>
            </ButtonItem>
          </PanelSectionRow>
        )}

        <PanelSectionRow>
          <Focusable
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(6, minmax(0, 1fr))",
              gap: "3px",
              width: "100%",
              padding: "2px 0",
            }}
            flow-children="horizontal"
          >
            {tabItems.map((item) => {
              const active = tab === item.key;
              return (
                <DialogButton
                  key={item.key}
                  ref={(el) => {
                    tabBtnRefs.current[item.key] = el;
                  }}
                  style={{
                    minWidth: 0,
                    padding: "6px 2px",
                    fontSize: "11px",
                    fontWeight: active ? 700 : 500,
                    background: active ? "#1a9fff" : undefined,
                    color: active ? "#fff" : undefined,
                  }}
                  onClick={() => setTab(item.key)}
                >
                  {item.label}
                </DialogButton>
              );
            })}
          </Focusable>
        </PanelSectionRow>
      </PanelSection>

      {/* 未連線時，非管理分頁顯示引導 */}
      {!status.inGame && tab !== "manage" && (
        <PanelSection>
          <PanelSectionRow>
            <div style={{ fontSize: "12px", color: "#bbb", lineHeight: 1.5 }}>{t.notConnectedHint}</div>
          </PanelSectionRow>
          <PanelSectionRow>
            <ButtonItem layout="below" onClick={() => setTab("manage")}>
              {t.goManage}
            </ButtonItem>
          </PanelSectionRow>
        </PanelSection>
      )}

      {/* 分頁 1：常用 */}
      {status.inGame && tab === "quick" && (
        <>
          <PanelSection title={t.secQuick}>
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                onClick={() => runAction({ type: "heal_party" }, t.healPartyToast)}
              >
                {t.healParty}
              </ButtonItem>
            </PanelSectionRow>

            <PanelSectionRow>
              <TextField
                label={`${t.customGoldLabel} (${t.currentGoldHint}: ${status.gold ?? 0})`}
                value={goldAmount}
                onChange={(e) => setGoldAmount(e.target.value)}
              />
            </PanelSectionRow>
            <PanelSectionRow>
              <Focusable
                style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px", width: "100%" }}
                flow-children="horizontal"
              >
                <DialogButton
                  style={{ minWidth: 0, padding: "8px 4px", fontSize: "12px" }}
                  onClick={async () => {
                    const res = await runAction(
                      { type: "add_gold", amount: Number(goldAmount || 0) },
                      `${t.goldUpdated} (+${goldAmount})`
                    );
                    if (res.ok && res.gold !== undefined) setGoldAmount(String(res.gold));
                  }}
                >
                  {t.addGold}
                </DialogButton>
                <DialogButton
                  style={{ minWidth: 0, padding: "8px 4px", fontSize: "12px" }}
                  onClick={async () => {
                    const res = await runAction(
                      { type: "set_gold", amount: Number(goldAmount || 0) },
                      `${t.goldUpdated} (= ${goldAmount})`
                    );
                    if (res.ok && res.gold !== undefined) setGoldAmount(String(res.gold));
                  }}
                >
                  {t.setGold}
                </DialogButton>
              </Focusable>
            </PanelSectionRow>
            <PanelSectionRow>
              <Focusable
                style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "4px", width: "100%" }}
                flow-children="horizontal"
              >
                {[
                  { amt: 10, label: "+10" },
                  { amt: 100, label: "+100" },
                  { amt: 1000, label: "+1K" },
                  { amt: 10000, label: "+10K" },
                ].map(({ amt, label }) => (
                  <DialogButton
                    key={`gold-quick-${amt}`}
                    style={{ minWidth: 0, padding: "6px 2px", fontSize: "11px" }}
                    onClick={async () => {
                      const res = await runAction(
                        { type: "add_gold", amount: amt },
                        `${t.goldUpdated} (${label})`
                      );
                      if (res.ok && res.gold !== undefined) setGoldAmount(String(res.gold));
                    }}
                  >
                    {label}
                  </DialogButton>
                ))}
              </Focusable>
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
                label={`${t.moveSpeed} (${status.moveSpeedLocked ? status.moveSpeed : t.defaultText})`}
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
              <SliderField
                label={`${t.gameSpeed} (${status.gameSpeed || 1}x)`}
                description={t.gameSpeedDesc}
                value={Number(status.gameSpeed || 1)}
                min={1}
                max={5}
                step={1}
                showValue
                onChange={(val) => runAction({ type: "set_game_speed", value: val })}
              />
            </PanelSectionRow>

            <PanelSectionRow>
              <ButtonItem
                layout="below"
                onClick={() =>
                  confirmDangerous(t.warnForceSaveTitle, t.warnForceSaveDesc, () => {
                    runAction({ type: "open_save" }, t.openSaveToast);
                  })
                }
              >
                {t.openSave}
              </ButtonItem>
            </PanelSectionRow>

            <PanelSectionRow>
              <ButtonItem
                layout="below"
                onClick={() =>
                  confirmDangerous(t.warnUnstuckTitle, t.warnUnstuckDesc, () => {
                    runAction({ type: "unstuck_event" }, t.unstuckEventToast);
                  })
                }
              >
                {t.unstuckEvent}
              </ButtonItem>
            </PanelSectionRow>
          </PanelSection>

          {status.inBattle && (
            <PanelSection title={t.secBattle}>
              <PanelSectionRow>
                <ButtonItem
                  layout="below"
                  onClick={() =>
                    confirmDangerous(t.warnBattleWinTitle, t.warnBattleWinDesc, () => {
                      runAction({ type: "battle_win" }, t.battleWin);
                    })
                  }
                >
                  {t.battleWin}
                </ButtonItem>
              </PanelSectionRow>
              <PanelSectionRow>
                <ButtonItem
                  layout="below"
                  onClick={() => runAction({ type: "battle_escape" }, t.battleEscape)}
                >
                  {t.battleEscape}
                </ButtonItem>
              </PanelSectionRow>
              <PanelSectionRow>
                <ButtonItem
                  layout="below"
                  onClick={() => runAction({ type: "enemy_hp_1" }, t.enemyHp1)}
                >
                  {t.enemyHp1}
                </ButtonItem>
              </PanelSectionRow>
            </PanelSection>
          )}
        </>
      )}

      {/* 分頁 2：角色（兩欄緊湊排版 + 基礎與自訂變數整合 + 編輯模式改名/排序/隱藏） */}
      {status.inGame && tab === "party" && (
        <PanelSection title={t.secParty}>
          {party.length > 0 && (
            <PanelSectionRow>
              <Focusable
                style={{
                  display: "grid",
                  gridTemplateColumns: party.length === 1 ? "1fr" : "1fr 1fr",
                  gap: "6px",
                  width: "100%",
                }}
                flow-children="grid"
              >
                {party.map((a) => {
                  const active = a.id === selectedActorId;
                  return (
                    <DialogButton
                      key={a.id}
                      style={{
                        minWidth: 0,
                        padding: "6px 6px",
                        fontSize: "11px",
                        fontWeight: active ? 700 : 500,
                        background: active ? "#1a9fff" : undefined,
                        color: active ? "#fff" : undefined,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                      onClick={() => selectActorById(a.id)}
                    >
                      {a.name} (Lv.{a.level})
                    </DialogButton>
                  );
                })}
              </Focusable>
            </PanelSectionRow>
          )}

          <PanelSectionRow>
            <Focusable
              style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px", width: "100%" }}
              flow-children="horizontal"
            >
              <DialogButton
                style={{ minWidth: 0, padding: "6px 4px", fontSize: "11px" }}
                onClick={async () => {
                  await loadParty();
                  await loadVariablesList();
                }}
              >
                {t.loadParty}
              </DialogButton>
              <DialogButton
                style={{
                  minWidth: 0,
                  padding: "6px 4px",
                  fontSize: "11px",
                  background: editLayoutMode ? "#1a9fff" : undefined,
                  color: editLayoutMode ? "#fff" : undefined,
                }}
                onClick={() => setEditLayoutMode((v) => !v)}
              >
                {editLayoutMode ? t.btnDoneLayout : `⚙ ${t.btnEditLayout}`}
              </DialogButton>
            </Focusable>
          </PanelSectionRow>

          {party.length > 0 && (
            <>
              {editLayoutMode && (
                <PanelSectionRow>
                  <div
                    style={{
                      width: "100%",
                      padding: "6px 8px",
                      borderRadius: "6px",
                      background: "rgba(245, 197, 66, 0.14)",
                      border: "1px solid #f5c542",
                      color: "#f5c542",
                      fontSize: "11px",
                      fontWeight: 600,
                      lineHeight: 1.4,
                    }}
                  >
                    {t.editModeBanner}
                  </div>
                </PanelSectionRow>
              )}

              <PanelSectionRow>
                {editLayoutMode ? (
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "8px",
                      width: "100%",
                      padding: "4px 0",
                    }}
                  >
                    {currentLayout.map((field, fieldIdx) => {
                      const isBase = field.kind === "base";
                      const isProp = field.kind === "prop";
                      const isSoftRestoreOnly = isBase || isProp;
                      const isHidden = Boolean(field.hidden);
                      const baseKey = field.key as BaseFieldKey;
                      const vid = field.kind === "var" ? Number(field.key) : 0;
                      const foundVar = field.kind === "var" ? variablesList.find((v) => v.id === vid) : null;
                      const defaultName = isBase
                        ? getBaseFieldDefaultLabel(baseKey)
                        : isProp
                        ? field.key
                        : foundVar
                        ? `#${vid} ${foundVar.name}`
                        : `#${vid}`;

                      return (
                        <div
                          key={`edit-${field.kind}-${field.key}`}
                          style={{
                            width: "100%",
                            display: "flex",
                            flexDirection: "column",
                            gap: "4px",
                            opacity: isHidden ? 0.55 : 1,
                          }}
                        >
                          <div
                            style={{
                              fontSize: "11px",
                              color: isHidden ? "#888" : "#f5c542",
                              fontWeight: 600,
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {`${fieldIdx + 1}：${defaultName}`}
                          </div>

                          {isHidden ? (
                            isSoftRestoreOnly ? (
                              <DialogButton
                                style={{
                                  minWidth: 0,
                                  padding: "4px 0",
                                  fontSize: "13px",
                                  fontWeight: 700,
                                  color: "#5ce65c",
                                  height: "30px",
                                }}
                                onClick={() => setFieldHidden(field.kind, field.key, false)}
                              >
                                ＋
                              </DialogButton>
                            ) : (
                              <Focusable
                                style={{
                                  display: "grid",
                                  gridTemplateColumns: "1fr 1fr",
                                  gap: "6px",
                                  width: "100%",
                                }}
                                flow-children="horizontal"
                              >
                                <DialogButton
                                  style={{
                                    minWidth: 0,
                                    padding: "4px 0",
                                    fontSize: "12px",
                                    color: "#ff7875",
                                    height: "30px",
                                  }}
                                  onClick={() =>
                                    confirmDangerous(t.warnPermDeleteTitle, t.warnPermDeleteDesc, () => {
                                      removePinnedVar(vid);
                                    })
                                  }
                                >
                                  🗑
                                </DialogButton>
                                <DialogButton
                                  style={{
                                    minWidth: 0,
                                    padding: "4px 0",
                                    fontSize: "13px",
                                    fontWeight: 700,
                                    color: "#5ce65c",
                                    height: "30px",
                                  }}
                                  onClick={() => setFieldHidden("var", field.key, false)}
                                >
                                  ＋
                                </DialogButton>
                              </Focusable>
                            )
                          ) : (
                            <Focusable
                              style={{
                                display: "grid",
                                gridTemplateColumns: "1fr 26px 26px 26px 26px",
                                gap: "3px",
                                width: "100%",
                                alignItems: "center",
                              }}
                              flow-children="horizontal"
                            >
                              <TextField
                                value={field.alias ?? ""}
                                onChange={(e) => setLayoutFieldAlias(field.kind, field.key, e.target.value)}
                              />
                              <DialogButton
                                style={{ minWidth: 0, padding: 0, fontSize: "12px", height: "32px" }}
                                onClick={() => setLayoutFieldAlias(field.kind, field.key, "")}
                              >
                                ↻
                              </DialogButton>
                              <DialogButton
                                style={{ minWidth: 0, padding: 0, fontSize: "11px", height: "32px" }}
                                onClick={() => moveLayoutField(field.kind, field.key, -1)}
                              >
                                ↑
                              </DialogButton>
                              <DialogButton
                                style={{ minWidth: 0, padding: 0, fontSize: "11px", height: "32px" }}
                                onClick={() => moveLayoutField(field.kind, field.key, 1)}
                              >
                                ↓
                              </DialogButton>
                              <DialogButton
                                style={{ minWidth: 0, padding: 0, fontSize: "11px", height: "32px" }}
                                onClick={() => setFieldHidden(field.kind, field.key, true)}
                              >
                                ✕
                              </DialogButton>
                            </Focusable>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <Focusable
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                      gap: "6px",
                      width: "100%",
                      padding: "4px 0",
                    }}
                    flow-children="grid"
                  >
                    {currentLayout
                      .filter((f) => !f.hidden)
                      .map((field) => {
                        const isBase = field.kind === "base";
                        const isProp = field.kind === "prop";
                        const baseKey = field.key as BaseFieldKey;
                        const vid = field.kind === "var" ? Number(field.key) : 0;
                        const foundVar = field.kind === "var" ? variablesList.find((v) => v.id === vid) : null;
                        const foundProp = isProp
                          ? (currentActor?.customProps || []).find((p) => p.key === field.key)
                          : null;
                        const defaultName = isBase
                          ? getBaseFieldDefaultLabel(baseKey)
                          : isProp
                          ? field.key
                          : foundVar
                          ? `#${vid} ${foundVar.name}`
                          : `#${vid}`;
                        const displayLabel = field.alias && field.alias.trim() ? field.alias.trim() : defaultName;
                        const valueStr = isBase
                          ? actorForm[baseKey]
                          : isProp
                          ? customPropEdits[field.key] ?? String(foundProp?.value ?? 0)
                          : pinnedEdits[vid] ?? String(foundVar?.value ?? 0);

                        return (
                          <div
                            key={`${field.kind}-${field.key}`}
                            style={{
                              minWidth: 0,
                              display: "flex",
                              flexDirection: "column",
                              gap: "3px",
                            }}
                          >
                            <div
                              style={{
                                fontSize: "11px",
                                color: isBase ? "#ccc" : isProp ? "#a8ff78" : "#80d4ff",
                                fontWeight: 600,
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {displayLabel}
                            </div>
                            <TextField
                              value={valueStr}
                              onChange={(e) => {
                                if (isBase) {
                                  setActorForm({ ...actorForm, [baseKey]: e.target.value });
                                } else if (isProp) {
                                  setCustomPropEdits({ ...customPropEdits, [field.key]: e.target.value });
                                } else {
                                  setPinnedEdits({ ...pinnedEdits, [vid]: e.target.value });
                                }
                              }}
                              onBlur={() => {
                                if (isBase) commitActorField(baseKey);
                                else if (isProp) commitActorCustomProp(field.key, displayLabel);
                                else commitPinnedVar(vid, displayLabel);
                              }}
                              onKeyDown={(e: any) => {
                                if (e && e.key === "Enter") {
                                  if (isBase) commitActorField(baseKey);
                                  else if (isProp) commitActorCustomProp(field.key, displayLabel);
                                  else commitPinnedVar(vid, displayLabel);
                                }
                              }}
                            />
                          </div>
                        );
                      })}
                  </Focusable>
                )}
              </PanelSectionRow>

              {editLayoutMode && currentLayout.some((f) => (f.kind === "base" || f.kind === "prop") && f.hidden) && (
                <PanelSectionRow>
                  <ButtonItem layout="below" onClick={restoreAllHiddenBaseFields}>
                    {t.btnRestoreHidden} ({currentLayout.filter((f) => (f.kind === "base" || f.kind === "prop") && f.hidden).length})
                  </ButtonItem>
                </PanelSectionRow>
              )}
            </>
          )}
        </PanelSection>
      )}

      {/* 分頁 2 延伸：搜尋並新增變數到此角色 */}
      {status.inGame && tab === "party" && currentActor && (
        <PanelSection title={t.secAddVarToActor}>

          <PanelSectionRow>
            <TextField
              label={t.addPinnedSearch}
              value={pinSearch}
              onChange={(e) => {
                setPinSearch(e.target.value);
                if (!e.target.value.trim()) setValueSearchResults(null);
              }}
            />
          </PanelSectionRow>

          {pinSearch !== "" && (
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                onClick={() => {
                  setPinSearch("");
                  setValueSearchResults(null);
                }}
              >
                {t.btnClear}
              </ButtonItem>
            </PanelSectionRow>
          )}

          {pinSearch.trim() !== "" && (
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                onClick={() => searchVariablesByValue(pinSearch)}
              >
                {t.btnSearchByValue} (= {pinSearch.trim()})
              </ButtonItem>
            </PanelSectionRow>
          )}

          {valueSearchResults !== null && (
            <>
              <PanelSectionRow>
                <div style={{ fontSize: "12px", color: "#5ce65c", fontWeight: 600 }}>
                  {valueSearchResults.length > 0
                    ? `${t.valueMatchCount}: ${valueSearchResults.length}`
                    : t.noValueMatch}
                </div>
              </PanelSectionRow>
              {valueSearchResults.slice(0, 20).map((v) => (
                <PanelSectionRow key={`valmatch-${v.id}`}>
                  <ButtonItem
                    layout="below"
                    label={`#${v.id} ${v.name}`}
                    description={`= ${String(v.value)}`}
                    onClick={() => addPinnedVar(v.id)}
                  >
                    {t.btnAddVar}
                  </ButtonItem>
                </PanelSectionRow>
              ))}
            </>
          )}

          {/^\d+$/.test(pinSearch.trim()) && !currentPinnedIds.includes(Number(pinSearch.trim())) && (
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                onClick={() => {
                  addPinnedVar(Number(pinSearch.trim()));
                  setPinSearch("");
                }}
              >
                {t.btnAddById} (#{pinSearch.trim()})
              </ButtonItem>
            </PanelSectionRow>
          )}

          {valueSearchResults === null &&
            filteredPinCandidates.slice(0, 10).map((v) => (
              <PanelSectionRow key={`cand-${v.id}`}>
                <ButtonItem
                  layout="below"
                  label={`#${v.id} ${v.name}`}
                  description={`= ${String(v.value)}`}
                  onClick={() => addPinnedVar(v.id)}
                >
                  {t.btnAddVar}
                </ButtonItem>
              </PanelSectionRow>
            ))}
        </PanelSection>
      )}

      {/* 分頁 2 延伸：角色技能管理（預設收合） */}
      {status.inGame && tab === "party" && currentActor && (
        <PanelSection title={t.secActorSkills}>
          <PanelSectionRow>
            <ButtonItem
              layout="below"
              onClick={() => {
                const next = !skillsOpen;
                setSkillsOpen(next);
                if (next) loadActorSkills(currentActor.id);
              }}
            >
              {skillsOpen ? t.btnHideSkills : t.btnToggleSkills}
            </ButtonItem>
          </PanelSectionRow>

          {skillsOpen && (
            <>
              <PanelSectionRow>
                <Focusable
                  style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px", width: "100%" }}
                  flow-children="horizontal"
                >
                  <DialogButton
                    style={{
                      minWidth: 0,
                      padding: "5px 4px",
                      fontSize: "11px",
                      background: skillFilter === "all" ? "#1a9fff" : undefined,
                      color: skillFilter === "all" ? "#fff" : undefined,
                    }}
                    onClick={() => {
                      setSkillFilter("all");
                      setSkillPage(0);
                    }}
                  >
                    {t.skillFilterAll} ({actorSkills.length})
                  </DialogButton>
                  <DialogButton
                    style={{
                      minWidth: 0,
                      padding: "5px 4px",
                      fontSize: "11px",
                      background: skillFilter === "learned" ? "#1a9fff" : undefined,
                      color: skillFilter === "learned" ? "#fff" : undefined,
                    }}
                    onClick={() => {
                      setSkillFilter("learned");
                      setSkillPage(0);
                    }}
                  >
                    {t.skillFilterLearned} ({actorSkills.filter((s) => s.learned || s.addedByTrait).length})
                  </DialogButton>
                </Focusable>
              </PanelSectionRow>

              <PanelSectionRow>
                <TextField
                  label={t.searchSkill}
                  value={skillSearch}
                  onChange={(e) => {
                    setSkillSearch(e.target.value);
                    setSkillPage(0);
                  }}
                />
              </PanelSectionRow>

              {skillSearch !== "" && (
                <PanelSectionRow>
                  <ButtonItem
                    layout="below"
                    onClick={() => {
                      setSkillSearch("");
                      setSkillPage(0);
                    }}
                  >
                    {t.btnClear}
                  </ButtonItem>
                </PanelSectionRow>
              )}

              {filteredSkills.length === 0 ? (
                <PanelSectionRow>
                  <div style={{ fontSize: "12px", color: "#aaa" }}>{t.noSkillsMatch}</div>
                </PanelSectionRow>
              ) : (
                <>
                  <PaginationBar
                    page={skillPage}
                    totalItems={filteredSkills.length}
                    pageSize={15}
                    prevText={t.btnPrevPage}
                    nextText={t.btnNextPage}
                    onChange={setSkillPage}
                  />
                  {filteredSkills.slice(skillPage * 15, (skillPage + 1) * 15).map((sk) => (
                    <PanelSectionRow key={`sk-${sk.id}`}>
                      <div
                        style={{
                          width: "100%",
                          display: "grid",
                          gridTemplateColumns: "1fr 64px",
                          gap: "6px",
                          alignItems: "center",
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              fontSize: "12px",
                              fontWeight: 600,
                              color: sk.learned ? "#5ce65c" : sk.addedByTrait ? "#80d4ff" : "#eee",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            #{sk.id} {sk.name}
                          </div>
                          <div style={{ fontSize: "10px", color: "#94a3b8" }}>
                            {sk.mpCost > 0 ? `MP ${sk.mpCost} ` : ""}
                            {sk.tpCost > 0 ? `TP ${sk.tpCost} ` : ""}
                            {sk.addedByTrait ? `[${t.skillTraitBadge}]` : ""}
                          </div>
                        </div>
                        <DialogButton
                          style={{
                            minWidth: 0,
                            padding: "5px 4px",
                            fontSize: "11px",
                            background: sk.learned ? undefined : "#1a9fff",
                            color: sk.learned ? undefined : "#fff",
                          }}
                          onClick={async () => {
                            const res = await runAction(
                              {
                                type: sk.learned ? "forget_skill" : "learn_skill",
                                actorId: currentActor.id,
                                skillId: sk.id,
                              },
                              `${sk.learned ? t.skillForgottenToast : t.skillLearnedToast}: ${sk.name}`
                            );
                            if (res.ok) await loadActorSkills(currentActor.id);
                          }}
                        >
                          {sk.learned ? t.btnForgetSkill : t.btnLearnSkill}
                        </DialogButton>
                      </div>
                    </PanelSectionRow>
                  ))}
                </>
              )}
            </>
          )}
        </PanelSection>
      )}

      {/* 分頁 3：道具 */}
      {status.inGame && tab === "items" && (
        <PanelSection title={t.secItems}>
          <PanelSectionRow>
            <Focusable
              style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "4px", width: "100%" }}
              flow-children="horizontal"
            >
              {(["items", "weapons", "armors"] as ItemCategory[]).map((cat) => (
                <DialogButton
                  key={cat}
                  style={{
                    minWidth: 0,
                    padding: "6px 2px",
                    fontSize: "11px",
                    background: itemCategory === cat ? "#1a9fff" : undefined,
                    color: itemCategory === cat ? "#fff" : undefined,
                  }}
                  onClick={() => {
                    setItemCategory(cat);
                    setItemPage(0);
                  }}
                >
                  {cat === "items" ? t.catItems : cat === "weapons" ? t.catWeapons : t.catArmors}
                </DialogButton>
              ))}
            </Focusable>
          </PanelSectionRow>

          <PanelSectionRow>
            <TextField
              label={t.searchItem}
              value={itemSearch}
              onChange={(e) => {
                setItemSearch(e.target.value);
                setItemPage(0);
              }}
            />
          </PanelSectionRow>

          {itemSearch !== "" && (
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                onClick={() => {
                  setItemSearch("");
                  setItemPage(0);
                }}
              >
                {t.btnClear}
              </ButtonItem>
            </PanelSectionRow>
          )}

          <PanelSectionRow>
            <ButtonItem
              layout="below"
              onClick={() =>
                confirmDangerous(t.warnAllItemsTitle, t.warnAllItemsDesc, async () => {
                  const res = await runAction(
                    { type: "gain_all_items", category: itemCategory, amount: 10 },
                    t.giveAll10
                  );
                  if (res.ok) await loadCatalog(itemCategory);
                })
              }
            >
              {t.giveAll10}
            </ButtonItem>
          </PanelSectionRow>

          {filteredItems.length === 0 ? (
            <PanelSectionRow>
              <div style={{ fontSize: "12px", color: "#aaa" }}>{t.noItemsMatch}</div>
            </PanelSectionRow>
          ) : (
            <>
              <PaginationBar
                page={itemPage}
                totalItems={filteredItems.length}
                pageSize={20}
                prevText={t.btnPrevPage}
                nextText={t.btnNextPage}
                onChange={setItemPage}
              />
              {filteredItems.slice(itemPage * 20, (itemPage + 1) * 20).map((item) => (
                <PanelSectionRow key={`${itemCategory}-${item.id}`}>
                  <div style={{ width: "100%", padding: "4px 0" }}>
                    <div style={{ fontSize: "12px", fontWeight: 600, marginBottom: "4px" }}>
                      #{item.id} {item.name} ({t.owned}: {item.qty})
                    </div>
                    <Focusable
                      style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "4px", width: "100%" }}
                      flow-children="horizontal"
                    >
                      {[-1, 1, 10].map((amt) => (
                        <DialogButton
                          key={amt}
                          style={{ minWidth: 0, padding: "4px 2px", fontSize: "11px" }}
                          onClick={async () => {
                            const res = await runAction(
                              { type: "gain_item", category: itemCategory, id: item.id, amount: amt },
                              `${item.name} ${amt > 0 ? `+${amt}` : amt}`
                            );
                            if (res.ok) await loadCatalog(itemCategory);
                          }}
                        >
                          {amt > 0 ? `+${amt}` : String(amt)}
                        </DialogButton>
                      ))}
                      <DialogButton
                        style={{ minWidth: 0, padding: "4px 2px", fontSize: "11px" }}
                        onClick={() => {
                          showModal(
                            <CustomItemQtyModal
                              title={t.customQtyTitle}
                              label={t.customQtyLabel}
                              itemName={item.name}
                              initialQty={item.qty}
                              okText={t.confirmOk}
                              cancelText={t.confirmCancel}
                              onConfirm={async (targetQty) => {
                                const delta = targetQty - item.qty;
                                const res = await runAction(
                                  { type: "gain_item", category: itemCategory, id: item.id, amount: delta },
                                  `${item.name} -> ${targetQty}`
                                );
                                if (res.ok) await loadCatalog(itemCategory);
                              }}
                            />
                          );
                        }}
                      >
                        {t.btnCustomQty}
                      </DialogButton>
                    </Focusable>
                  </div>
                </PanelSectionRow>
              ))}
            </>
          )}
        </PanelSection>
      )}

      {/* 分頁 4：地圖（緊湊一屏顯示：迷你地圖置頂，底下為立即傳送與放大檢視，再下方為目前地圖與讀取清單） */}
      {status.inGame && tab === "map" && (
        <PanelSection>
          <PanelSectionRow>
            <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: "6px" }}>
              {maps.length > 0 && mapPreview && mapPreview.id === selectedMapId && (
                <>
                  <div
                    style={{
                      fontSize: "11px",
                      fontWeight: 700,
                      color: "#80d4ff",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    #{mapPreview.id} {maps.find((m) => m.id === mapPreview.id)?.name || ""} ({mapPreview.width}x{mapPreview.height}) · ({tpX}, {tpY})
                  </div>
                  <Focusable
                    tabIndex={0}
                    onFocus={() => setMiniPadFocused(true)}
                    onBlur={() => {
                      setMiniPadFocused(false);
                      setMiniPadActive(false);
                    }}
                    onActivate={(e: any) => {
                      e?.preventDefault?.();
                      e?.stopPropagation?.();
                      if (!miniPadActive) {
                        setMiniPadActive(true);
                      } else {
                        setMiniPadActive(false);
                        executeTeleport(mapPreview.id, Number(tpX || 0), Number(tpY || 0));
                      }
                    }}
                    onCancelButton={
                      miniPadActive
                        ? (e: any) => {
                            e?.preventDefault?.();
                            e?.stopPropagation?.();
                            setMiniPadActive(false);
                          }
                        : undefined
                    }
                    onGamepadDirection={
                      miniPadActive
                        ? (e: any) => {
                            const btn = e?.detail?.button;
                            const cx = Math.max(0, Math.min(mapPreview.width - 1, Number(tpX || 0)));
                            const cy = Math.max(0, Math.min(mapPreview.height - 1, Number(tpY || 0)));
                            if (btn === GamepadButton.DIR_UP) {
                              e.preventDefault?.();
                              e.stopPropagation?.();
                              setTpY(String(Math.max(0, cy - 1)));
                            } else if (btn === GamepadButton.DIR_DOWN) {
                              e.preventDefault?.();
                              e.stopPropagation?.();
                              setTpY(String(Math.min(mapPreview.height - 1, cy + 1)));
                            } else if (btn === GamepadButton.DIR_LEFT) {
                              e.preventDefault?.();
                              e.stopPropagation?.();
                              setTpX(String(Math.max(0, cx - 1)));
                            } else if (btn === GamepadButton.DIR_RIGHT) {
                              e.preventDefault?.();
                              e.stopPropagation?.();
                              setTpX(String(Math.min(mapPreview.width - 1, cx + 1)));
                            }
                          }
                        : undefined
                    }
                    style={{
                      width: "100%",
                      outline: "none",
                      borderRadius: "8px",
                      padding: "2px",
                      boxShadow: miniPadActive
                        ? "0 0 0 2px #38bdf8"
                        : miniPadFocused
                        ? "0 0 0 1px rgba(128,212,255,0.6)"
                        : "none",
                    }}
                  >
                    <MapPreviewCanvas
                      data={mapPreview}
                      maxWidth={272}
                      maxHeight={184}
                      playerX={status.mapId === mapPreview.id ? status.x : undefined}
                      playerY={status.mapId === mapPreview.id ? status.y : undefined}
                      targetX={Number(tpX || 0)}
                      targetY={Number(tpY || 0)}
                      legendLabels={mapLegendLabels}
                      onPick={(x, y) => {
                        setTpX(String(x));
                        setTpY(String(y));
                      }}
                      onDoublePick={
                        fastTeleport
                          ? (x, y) => executeTeleport(mapPreview.id, x, y, true)
                          : undefined
                      }
                    />
                    {(miniPadActive || miniPadFocused) && (
                      <div
                        style={{
                          fontSize: "10px",
                          color: miniPadActive ? "#38bdf8" : "#94a3b8",
                          textAlign: "center",
                          marginTop: "2px",
                          fontWeight: miniPadActive ? 700 : 400,
                        }}
                      >
                        {miniPadActive ? t.miniPadActiveHint : t.miniPadFocusHint}
                      </div>
                    )}
                  </Focusable>
                  <Focusable
                    style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px", width: "100%" }}
                    flow-children="horizontal"
                  >
                    <DialogButton
                      style={{ minWidth: 0, padding: "6px 4px", fontSize: "12px" }}
                      onClick={() => executeTeleport(selectedMapId, Number(tpX), Number(tpY))}
                    >
                      {t.teleportBtn}
                    </DialogButton>
                    <DialogButton
                      style={{ minWidth: 0, padding: "6px 4px", fontSize: "12px" }}
                      onClick={() => {
                        const mapName = maps.find((m) => m.id === mapPreview.id)?.name || "";
                        showModal(
                          <ExpandedMapModal
                            title={mapName}
                            hint={t.mapPreviewHint}
                            padHint={t.mapPadHint}
                            teleportText={t.teleportBtn}
                            closeText={t.mapModalClose}
                            fitText={t.mapZoomFit}
                            centerPlayerText={t.mapCenterPlayer}
                            centerTargetText={t.mapCenterTarget}
                            legendLabels={mapLegendLabels}
                            data={mapPreview}
                            playerX={status.mapId === mapPreview.id ? status.x : undefined}
                            playerY={status.mapId === mapPreview.id ? status.y : undefined}
                            initialX={Number(tpX || 0)}
                            initialY={Number(tpY || 0)}
                            fastTeleport={fastTeleport}
                            onPick={(x, y) => {
                              setTpX(String(x));
                              setTpY(String(y));
                            }}
                            onTeleport={(x, y) => {
                              setTpX(String(x));
                              setTpY(String(y));
                              executeTeleport(mapPreview.id, x, y, true);
                            }}
                          />
                        );
                      }}
                    >
                      {t.btnExpandMap}
                    </DialogButton>
                  </Focusable>
                </>
              )}

              <Focusable
                style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px", width: "100%" }}
                flow-children="horizontal"
              >
                <DialogButton
                  style={{ minWidth: 0, padding: "5px 4px", fontSize: "11px" }}
                  onClick={() => jumpToCurrentMap()}
                >
                  {t.btnCurrentMap} {status.mapId ? `(#${status.mapId})` : ""}
                </DialogButton>
                <DialogButton
                  style={{ minWidth: 0, padding: "5px 4px", fontSize: "11px" }}
                  onClick={loadMaps}
                >
                  {t.loadMaps} ({maps.length})
                </DialogButton>
              </Focusable>
            </div>
          </PanelSectionRow>

          {maps.length > 0 && (
            <>
              <PanelSectionRow>
                <ToggleField
                  label={t.fastTeleportLabel}
                  description={t.fastTeleportDesc}
                  checked={fastTeleport}
                  onChange={handleToggleFastTeleport}
                />
              </PanelSectionRow>

              <PanelSectionRow>
                <Focusable
                  style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px", width: "100%" }}
                  flow-children="horizontal"
                >
                  <TextField label={t.coordX} value={tpX} onChange={(e) => setTpX(e.target.value)} />
                  <TextField label={t.coordY} value={tpY} onChange={(e) => setTpY(e.target.value)} />
                </Focusable>
              </PanelSectionRow>
              {!(mapPreview && mapPreview.id === selectedMapId) && (
                <PanelSectionRow>
                  <ButtonItem
                    layout="below"
                    onClick={() =>
                      confirmDangerous(t.warnTeleportTitle, t.warnTeleportDesc, () => {
                        runAction(
                          { type: "teleport", mapId: selectedMapId, x: Number(tpX), y: Number(tpY) },
                          `Teleport -> #${selectedMapId} (${tpX}, ${tpY})`
                        );
                      })
                    }
                  >
                    {t.teleportBtn}
                  </ButtonItem>
                </PanelSectionRow>
              )}

              <PanelSectionRow>
                <TextField
                  label={t.mapSearchPlaceholder}
                  value={mapSearch}
                  onChange={(e) => {
                    setMapSearch(e.target.value);
                    setMapPage(0);
                  }}
                />
              </PanelSectionRow>
              {mapSearch !== "" && (
                <PanelSectionRow>
                  <ButtonItem
                    layout="below"
                    onClick={() => {
                      setMapSearch("");
                      setMapPage(0);
                    }}
                  >
                    {t.btnClear}
                  </ButtonItem>
                </PanelSectionRow>
              )}

              <PaginationBar
                page={mapPage}
                totalItems={filteredMaps.length}
                pageSize={15}
                prevText={t.btnPrevPage}
                nextText={t.btnNextPage}
                onChange={setMapPage}
              />

              {filteredMaps.slice(mapPage * 15, (mapPage + 1) * 15).map((m) => {
                const isSel = m.id === selectedMapId;
                const isCur = m.id === status.mapId;
                return (
                  <PanelSectionRow key={`map-item-${m.id}`}>
                    <ButtonItem
                      layout="below"
                      onClick={() => {
                        setSelectedMapId(m.id);
                        loadMapPreview(m.id);
                      }}
                    >
                      <span style={{ color: isSel ? "#80d4ff" : undefined, fontWeight: isSel ? 700 : 400 }}>
                        {isSel ? "▶ " : ""}#{m.id} {m.name} {isCur ? `[${t.mapCurrentBadge}]` : ""}
                      </span>
                    </ButtonItem>
                  </PanelSectionRow>
                );
              })}
            </>
          )}
        </PanelSection>
      )}

      {/* 分頁 5：變數（變數快照篩選器 + 開關與變數讀寫） */}
      {status.inGame && tab === "vars" && (
        <>
          <PanelSection title={t.secVarScanner}>
            <PanelSectionRow>
              <ButtonItem layout="below" onClick={takeVariableSnapshot}>
                {t.scanTakeSnapshot}
              </ButtonItem>
            </PanelSectionRow>

            <PanelSectionRow>
              <div style={{ fontSize: "11px", color: scanBaseline ? "#5ce65c" : "#aaa", lineHeight: 1.4 }}>
                {scanCandidates !== null
                  ? `${t.scanCandidateCount}: ${scanCandidates.length}`
                  : scanBaseline
                  ? `${t.scanSnapshotReady} (${Object.keys(scanBaseline).length})`
                  : t.scanNoSnapshot}
              </div>
            </PanelSectionRow>

            <PanelSectionRow>
              <Focusable
                style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px", width: "100%" }}
                flow-children="horizontal"
              >
                <DialogButton
                  style={{ minWidth: 0, padding: "6px 2px", fontSize: "11px" }}
                  onClick={() => filterVariableSnapshot("changed")}
                >
                  {t.scanChanged}
                </DialogButton>
                <DialogButton
                  style={{ minWidth: 0, padding: "6px 2px", fontSize: "11px" }}
                  onClick={() => filterVariableSnapshot("unchanged")}
                >
                  {t.scanUnchanged}
                </DialogButton>
              </Focusable>
            </PanelSectionRow>

            <PanelSectionRow>
              <Focusable
                style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px", width: "100%" }}
                flow-children="horizontal"
              >
                <DialogButton
                  style={{ minWidth: 0, padding: "6px 2px", fontSize: "11px" }}
                  onClick={() => filterVariableSnapshot("increased")}
                >
                  {t.scanIncreased}
                </DialogButton>
                <DialogButton
                  style={{ minWidth: 0, padding: "6px 2px", fontSize: "11px" }}
                  onClick={() => filterVariableSnapshot("decreased")}
                >
                  {t.scanDecreased}
                </DialogButton>
              </Focusable>
            </PanelSectionRow>

            <PanelSectionRow>
              <TextField
                label={t.scanExactLabel}
                value={scanExactVal}
                onChange={(e) => setScanExactVal(e.target.value)}
              />
            </PanelSectionRow>
            {scanExactVal !== "" && (
              <PanelSectionRow>
                <ButtonItem layout="below" onClick={() => setScanExactVal("")}>
                  {t.btnClear}
                </ButtonItem>
              </PanelSectionRow>
            )}
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                disabled={scanExactVal.trim() === ""}
                onClick={() => filterVariableSnapshot("exact", scanExactVal)}
              >
                {t.scanExactBtn}
              </ButtonItem>
            </PanelSectionRow>

            {scanCandidates !== null &&
              scanCandidates.slice(0, 20).map((c) => (
                <PanelSectionRow key={`sc-${c.id}`}>
                  <div style={{ width: "100%", padding: "4px 0" }}>
                    <div style={{ fontSize: "12px", fontWeight: 600, marginBottom: "4px" }}>
                      #{c.id} {c.name}: {String(c.prev)} → <span style={{ color: "#5ce65c" }}>{String(c.curr)}</span>
                    </div>
                    <Focusable
                      style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px", width: "100%" }}
                      flow-children="horizontal"
                    >
                      <DialogButton
                        style={{ minWidth: 0, padding: "4px 2px", fontSize: "11px" }}
                        onClick={() => {
                          setVarId(String(c.id));
                          setVarInfo({ name: c.name, value: c.curr });
                          setVarVal(String(c.curr ?? 0));
                          toaster.toast({ title: "RPGM Bridge", body: `#${c.id} ${c.name}` });
                        }}
                      >
                        {t.scanEditVar}
                      </DialogButton>
                      <DialogButton
                        style={{ minWidth: 0, padding: "4px 2px", fontSize: "11px" }}
                        onClick={() => {
                          const targetActorId = selectedActorId || (party[0] ? party[0].id : 1);
                          if (!selectedActorId && targetActorId) setSelectedActorId(targetActorId);
                          addPinnedVar(c.id);
                        }}
                      >
                        {t.scanPinToActor}
                      </DialogButton>
                    </Focusable>
                  </div>
                </PanelSectionRow>
              ))}
          </PanelSection>

          <PanelSection title={t.secSwitchVar}>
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
                onClick={async () => {
                  const res = await sendBridgeAction({ type: "get_switch", id: Number(switchId) });
                  if (res.ok) {
                    setSwitchInfo({ name: String(res.name || ""), value: Boolean(res.value) });
                  }
                }}
              >
                {t.querySwitch}
              </ButtonItem>
            </PanelSectionRow>
            {switchInfo && (
              <PanelSectionRow>
                <div style={{ fontSize: "12px", color: "#ccc" }}>
                  #{switchId} {switchInfo.name || "(無名稱)"} ：{" "}
                  <strong style={{ color: switchInfo.value ? "#5ce65c" : "#aaa" }}>
                    {switchInfo.value ? "ON" : "OFF"}
                  </strong>
                </div>
              </PanelSectionRow>
            )}
            <PanelSectionRow>
              <Focusable
                style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px", width: "100%" }}
                flow-children="horizontal"
              >
                <DialogButton
                  style={{ minWidth: 0, padding: "8px 4px", fontSize: "12px" }}
                  onClick={() =>
                    confirmDangerous(t.warnSwitchTitle, t.warnSwitchDesc, async () => {
                      const res = await runAction(
                        { type: "set_switch", id: Number(switchId), value: true },
                        `Switch #${switchId} -> ON`
                      );
                      if (res.ok) setSwitchInfo((prev) => ({ name: prev?.name || "", value: true }));
                    })
                  }
                >
                  {t.setOn}
                </DialogButton>
                <DialogButton
                  style={{ minWidth: 0, padding: "8px 4px", fontSize: "12px" }}
                  onClick={() =>
                    confirmDangerous(t.warnSwitchTitle, t.warnSwitchDesc, async () => {
                      const res = await runAction(
                        { type: "set_switch", id: Number(switchId), value: false },
                        `Switch #${switchId} -> OFF`
                      );
                      if (res.ok) setSwitchInfo((prev) => ({ name: prev?.name || "", value: false }));
                    })
                  }
                >
                  {t.setOff}
                </DialogButton>
              </Focusable>
            </PanelSectionRow>

            <PanelSectionRow>
              <TextField label={t.varId} value={varId} onChange={(e) => setVarId(e.target.value)} />
            </PanelSectionRow>
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                onClick={async () => {
                  const res = await sendBridgeAction({ type: "get_variable", id: Number(varId) });
                  if (res.ok) {
                    setVarInfo({ name: String(res.name || ""), value: res.value });
                    setVarVal(String(res.value ?? 0));
                  }
                }}
              >
                {t.queryVar}
              </ButtonItem>
            </PanelSectionRow>
            {varInfo && (
              <PanelSectionRow>
                <div style={{ fontSize: "12px", color: "#ccc" }}>
                  #{varId} {varInfo.name || "(無名稱)"} ：<strong>{String(varInfo.value)}</strong>
                </div>
              </PanelSectionRow>
            )}
            <PanelSectionRow>
              <TextField label={t.varVal} value={varVal} onChange={(e) => setVarVal(e.target.value)} />
            </PanelSectionRow>
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                onClick={() =>
                  confirmDangerous(t.warnVarTitle, t.warnVarDesc, async () => {
                    const parsed = Number.isNaN(Number(varVal)) ? varVal : Number(varVal);
                    const res = await runAction(
                      { type: "set_variable", id: Number(varId), value: parsed },
                      `Var #${varId} -> ${varVal}`
                    );
                    if (res.ok) {
                      setVarInfo((prev) => ({ name: prev?.name || "", value: parsed }));
                      await loadVariablesList();
                    }
                  })
                }
              >
                {t.writeVar}
              </ButtonItem>
            </PanelSectionRow>

            <PanelSectionRow>
              <ButtonItem layout="below" onClick={loadVariablesList}>
                {t.loadVarsList} ({variablesList.length})
              </ButtonItem>
            </PanelSectionRow>
            <PanelSectionRow>
              <TextField
                label={t.searchVarPlaceholder}
                value={varSearch}
                onChange={(e) => {
                  setVarSearch(e.target.value);
                  setVarPage(0);
                  if (!e.target.value.trim()) setValueSearchResults(null);
                }}
              />
            </PanelSectionRow>
            {varSearch !== "" && (
              <PanelSectionRow>
                <ButtonItem
                  layout="below"
                  onClick={() => {
                    setVarSearch("");
                    setVarPage(0);
                    setValueSearchResults(null);
                  }}
                >
                  {t.btnClear}
                </ButtonItem>
              </PanelSectionRow>
            )}
            {varSearch.trim() !== "" && (
              <PanelSectionRow>
                <ButtonItem layout="below" onClick={() => searchVariablesByValue(varSearch)}>
                  {t.btnSearchByValue} (= {varSearch.trim()})
                </ButtonItem>
              </PanelSectionRow>
            )}
            {valueSearchResults !== null && (
              <>
                <PanelSectionRow>
                  <div style={{ fontSize: "12px", color: "#5ce65c", fontWeight: 600 }}>
                    {valueSearchResults.length > 0
                      ? `${t.valueMatchCount}: ${valueSearchResults.length}`
                      : t.noValueMatch}
                  </div>
                </PanelSectionRow>
                {valueSearchResults.slice(0, 20).map((v) => (
                  <PanelSectionRow key={`adv-valmatch-${v.id}`}>
                    <ButtonItem
                      layout="below"
                      label={`#${v.id} ${v.name}`}
                      description={`= ${String(v.value)}`}
                      onClick={() => {
                        setVarId(String(v.id));
                        setVarInfo({ name: v.name, value: v.value });
                        setVarVal(String(v.value ?? 0));
                      }}
                    >
                      #{v.id} ({String(v.value)})
                    </ButtonItem>
                  </PanelSectionRow>
                ))}
              </>
            )}
            {valueSearchResults === null && (
              <>
                <PaginationBar
                  page={varPage}
                  totalItems={filteredVars.length}
                  pageSize={20}
                  prevText={t.btnPrevPage}
                  nextText={t.btnNextPage}
                  onChange={setVarPage}
                />
                {filteredVars.slice(varPage * 20, (varPage + 1) * 20).map((v) => (
                  <PanelSectionRow key={`var-${v.id}`}>
                    <ButtonItem
                      layout="below"
                      label={`#${v.id} ${v.name}`}
                      description={`= ${String(v.value)}`}
                      onClick={() => {
                        setVarId(String(v.id));
                        setVarInfo({ name: v.name, value: v.value });
                        setVarVal(String(v.value ?? 0));
                      }}
                    >
                      #{v.id} ({String(v.value)})
                    </ButtonItem>
                  </PanelSectionRow>
                ))}
              </>
            )}
          </PanelSection>
        </>
      )}

      {/* 分頁 5：管理（執行中偵測、手動資料夾掃描、語言） */}
      {tab === "manage" && (
        <>
          <PanelSection title={t.secRunning}>
            {runningGames.length === 0 ? (
              <PanelSectionRow>
                <div style={{ fontSize: "12px", color: "#aaa" }}>{t.noRunning}</div>
              </PanelSectionRow>
            ) : (
              runningGames.map((g) => (
                <React.Fragment key={g.path}>
                  <PanelSectionRow>
                    <ButtonItem
                      layout="below"
                      label={`${g.name} [${g.engine}]`}
                      description={`${g.injected ? t.runningInjectedNeedRestart : t.runningNotInjected}\n${g.path}`}
                      onClick={() => handleToggleInject(g)}
                    >
                      {g.injected ? t.btnUninject : t.btnInject}
                    </ButtonItem>
                  </PanelSectionRow>
                  {g.injected && (
                    <>
                      <PanelSectionRow>
                        <ButtonItem layout="below" onClick={() => handleUpdateBridge(g)}>
                          {t.btnUpdateBridge}
                        </ButtonItem>
                      </PanelSectionRow>
                      <PanelSectionRow>
                        <ButtonItem layout="below" onClick={handleTwoStepRestartGame}>
                          <span style={{ color: restartArmed ? "#ff7875" : undefined }}>
                            {restartArmed ? t.btnRestartGameConfirm : t.btnRestartGame}
                          </span>
                        </ButtonItem>
                      </PanelSectionRow>
                    </>
                  )}
                </React.Fragment>
              ))
            )}
            <PanelSectionRow>
              <ButtonItem layout="below" onClick={refreshStatusAndRunning}>
                {t.rescanRunning}
              </ButtonItem>
            </PanelSectionRow>
          </PanelSection>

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
              <React.Fragment key={g.path}>
                <PanelSectionRow>
                  <ButtonItem
                    layout="below"
                    label={`${g.name} [${g.engine}]`}
                    description={`${g.injected ? t.injectedDesc : t.notInjectedDesc}\n${g.path}`}
                    onClick={() => handleToggleInject(g)}
                  >
                    {g.injected ? t.btnUninject : t.btnInject}
                  </ButtonItem>
                </PanelSectionRow>
                {g.injected && (
                  <PanelSectionRow>
                    <ButtonItem layout="below" onClick={() => handleUpdateBridge(g)}>
                      {t.btnUpdateBridge}
                    </ButtonItem>
                  </PanelSectionRow>
                )}
              </React.Fragment>
            ))}
          </PanelSection>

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
      )}
    </Focusable>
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

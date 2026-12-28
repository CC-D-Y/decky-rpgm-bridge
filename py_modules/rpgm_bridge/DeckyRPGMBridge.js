/*:
 * @target MZ MV
 * @plugindesc [Decky RPGM Bridge] Zero-UI local bridge for Steam Deck Decky Loader sidebar.
 * @author User
 *
 * @help
 * Automatically injected by the "RPGM Deck Bridge" Decky Loader plugin.
 * Opens a localhost-only HTTP server on 127.0.0.1:45910 inside NW.js so
 * Decky's native sidebar UI can read and modify RPG Maker MV/MZ states
 * without cluttering the game screen.
 */

(() => {
    "use strict";

    if (typeof require !== "function") {
        return;
    }

    const PORT = 45910;
    const HOST = "127.0.0.1";
    const BRIDGE_VERSION = "1.3.4";

    const state = {
        godMode: false,
        noClip: false,
        noEncounter: false,
        lockedMoveSpeed: null,
        gameSpeed: 1,
    };

    // 1. Player hooks (No Clip, Move Speed, No Encounter)
    if (typeof Game_Player !== "undefined") {
        const _Game_Player_isThrough = Game_Player.prototype.isThrough;
        Game_Player.prototype.isThrough = function () {
            if (state.noClip) return true;
            return _Game_Player_isThrough.call(this);
        };

        const _Game_Player_realMoveSpeed = Game_Player.prototype.realMoveSpeed;
        Game_Player.prototype.realMoveSpeed = function () {
            if (state.lockedMoveSpeed !== null) return state.lockedMoveSpeed;
            return _Game_Player_realMoveSpeed.call(this);
        };

        const _Game_Player_canEncounter = Game_Player.prototype.canEncounter;
        Game_Player.prototype.canEncounter = function () {
            if (state.noEncounter) return false;
            return _Game_Player_canEncounter.call(this);
        };
    }

    // 2. God Mode hook
    if (typeof Game_Actor !== "undefined") {
        const _Game_Actor_gainHp = Game_Actor.prototype.gainHp;
        Game_Actor.prototype.gainHp = function (value) {
            if (state.godMode && value < 0) return;
            return _Game_Actor_gainHp.call(this, value);
        };
    }

    // 3. Game Speed hook (supports both MV updateMain and MZ updateMain)
    if (typeof SceneManager !== "undefined" && typeof SceneManager.updateScene === "function") {
        const _SceneManager_updateScene = SceneManager.updateScene;
        SceneManager.updateScene = function () {
            const mult = Math.max(1, Math.min(5, Math.trunc(state.gameSpeed || 1)));
            for (let i = 0; i < mult; i++) {
                _SceneManager_updateScene.call(this);
            }
        };
    }

    function isGameReady() {
        return (
            typeof $gameParty !== "undefined" &&
            $gameParty !== null &&
            typeof $gamePlayer !== "undefined" &&
            $gamePlayer !== null &&
            typeof $gameMap !== "undefined" &&
            $gameMap !== null
        );
    }

    function isInBattle() {
        return (
            typeof $gameParty !== "undefined" &&
            $gameParty !== null &&
            typeof $gameParty.inBattle === "function" &&
            Boolean($gameParty.inBattle())
        );
    }

    const BUILTIN_ACTOR_KEYS = new Set([
        "_actorId", "_name", "_nickname", "_profile", "_classId", "_level",
        "_characterName", "_characterIndex", "_faceName", "_faceIndex", "_battlerName",
        "_exp", "_skills", "_equips", "_actionInputIndex", "_lastMenuSkill",
        "_lastBattleSkill", "_lastCommandSymbol", "_stateSteps", "_hp", "_mp", "_tp",
        "_hidden", "_paramPlus", "_states", "_stateTurns", "_buffs", "_buffTurns",
        "_actions", "_speed", "_result", "_actionState", "_lastTargetIndex",
        "_animations", "_damagePopup", "_effectType", "_motionType", "_weaponImageId",
        "_motionRefresh", "_selected", "_tpbState", "_tpbChargeTime", "_tpbCastTime",
        "_tpbIdleTime", "_tpbTurnCount", "_tpbTurnEnd", "_battlerHue",
    ]);

    function getStatus() {
        const engine = typeof Utils !== "undefined" && Utils.RPGMAKER_NAME ? Utils.RPGMAKER_NAME : "MV/MZ";
        const gameTitle =
            typeof $dataSystem !== "undefined" && $dataSystem && $dataSystem.gameTitle
                ? String($dataSystem.gameTitle).trim()
                : "";
        if (!isGameReady()) {
            return {
                ok: true,
                connected: true,
                inGame: false,
                engine,
                gameTitle,
                bridgeVersion: BRIDGE_VERSION,
            };
        }

        return {
            ok: true,
            connected: true,
            inGame: true,
            inBattle: isInBattle(),
            engine,
            gameTitle,
            bridgeVersion: BRIDGE_VERSION,
            gold: $gameParty.gold(),
            mapId: $gameMap.mapId(),
            x: $gamePlayer.x,
            y: $gamePlayer.y,
            partySize: $gameParty.members().length,
            godMode: state.godMode,
            noClip: state.noClip,
            noEncounter: state.noEncounter,
            moveSpeed: state.lockedMoveSpeed !== null ? state.lockedMoveSpeed : $gamePlayer.moveSpeed(),
            moveSpeedLocked: state.lockedMoveSpeed !== null,
            gameSpeed: state.gameSpeed,
        };
    }

    function getParty() {
        if (!isGameReady()) return { ok: false, error: "Game save is not loaded yet." };
        const members = $gameParty.members().map((actor) => {
            const customProps = [];
            try {
                Object.keys(actor).forEach((key) => {
                    if (BUILTIN_ACTOR_KEYS.has(key)) return;
                    const val = actor[key];
                    if (typeof val === "number" && Number.isFinite(val)) {
                        customProps.push({ key, value: val });
                    }
                });
            } catch (_) {
                // ignore inspection error
            }
            return {
                id: actor.actorId(),
                name: actor.name(),
                level: actor.level,
                exp: typeof actor.currentExp === "function" ? actor.currentExp() : 0,
                hp: actor.hp,
                mhp: actor.mhp,
                mp: actor.mp,
                mmp: actor.mmp,
                atk: actor.atk,
                def: actor.def,
                mat: actor.mat,
                mdf: actor.mdf,
                agi: actor.agi,
                luk: actor.luk,
                customProps,
            };
        });
        return { ok: true, members };
    }

    function getCatalog(category) {
        if (!isGameReady()) return { ok: false, error: "Game save is not loaded yet." };
        let source = null;
        if (category === "items" && typeof $dataItems !== "undefined") source = $dataItems;
        else if (category === "weapons" && typeof $dataWeapons !== "undefined") source = $dataWeapons;
        else if (category === "armors" && typeof $dataArmors !== "undefined") source = $dataArmors;
        if (!Array.isArray(source)) return { ok: false, error: "Invalid catalog category" };

        const list = [];
        for (let i = 1; i < source.length; i++) {
            const item = source[i];
            if (!item || !item.name || !String(item.name).trim()) continue;
            list.push({
                id: item.id,
                name: String(item.name).trim(),
                qty: $gameParty.numItems(item),
            });
        }
        return { ok: true, category, items: list };
    }

    function getSwitchesList() {
        if (!isGameReady()) return { ok: false, error: "Game save is not loaded yet." };
        const names =
            typeof $dataSystem !== "undefined" && $dataSystem && Array.isArray($dataSystem.switches)
                ? $dataSystem.switches
                : [];
        const list = [];
        for (let i = 1; i < names.length; i++) {
            const name = names[i] ? String(names[i]).trim() : "";
            if (!name) continue;
            list.push({ id: i, name, value: Boolean($gameSwitches.value(i)) });
        }
        return { ok: true, items: list };
    }

    function getVariablesList(valueFilter, includeAll) {
        if (!isGameReady()) return { ok: false, error: "Game save is not loaded yet." };
        const names =
            typeof $dataSystem !== "undefined" && $dataSystem && Array.isArray($dataSystem.variables)
                ? $dataSystem.variables
                : [];
        const dataArr =
            typeof $gameVariables !== "undefined" && $gameVariables && Array.isArray($gameVariables._data)
                ? $gameVariables._data
                : [];
        const maxLen = Math.max(names.length, dataArr.length);
        const hasValFilter = valueFilter !== null && valueFilter !== undefined && String(valueFilter).trim() !== "";
        const targetStr = hasValFilter ? String(valueFilter).trim() : "";

        const list = [];
        for (let i = 1; i < maxLen; i++) {
            const name = names[i] ? String(names[i]).trim() : "";
            const val = $gameVariables.value(i);
            if (hasValFilter) {
                if (String(val) === targetStr) {
                    list.push({ id: i, name: name || "(Unnamed)", value: val });
                }
            } else if (includeAll) {
                list.push({ id: i, name: name || "(Unnamed)", value: val });
            } else if (name) {
                list.push({ id: i, name, value: val });
            }
        }
        return { ok: true, items: list };
    }

    function getMaps() {
        if (!isGameReady()) return { ok: false, error: "Game save is not loaded yet." };
        if (typeof $dataMapInfos === "undefined" || !Array.isArray($dataMapInfos)) {
            return { ok: false, error: "$dataMapInfos unavailable" };
        }
        const maps = [];
        for (let i = 1; i < $dataMapInfos.length; i++) {
            const info = $dataMapInfos[i];
            if (!info || !info.name) continue;
            maps.push({
                id: info.id,
                name: String(info.name).trim(),
            });
        }
        return { ok: true, maps };
    }

    function getMapData(mapId) {
        if (!isGameReady()) return { ok: false, error: "Game save is not loaded yet." };
        const id = Math.max(1, Math.trunc(Number(mapId || 1)));
        const padded = id < 10 ? "00" + id : id < 100 ? "0" + id : String(id);
        const filename = "Map" + padded + ".json";

        try {
            const fs = require("fs");
            const path = require("path");
            const baseDir = process.cwd();
            const mainDir =
                typeof process !== "undefined" &&
                process.mainModule &&
                process.mainModule.filename
                    ? path.dirname(process.mainModule.filename)
                    : baseDir;
            const candidates = [
                path.join(mainDir, "data", filename),
                path.join(mainDir, "www", "data", filename),
                path.join(baseDir, "www", "data", filename),
                path.join(baseDir, "data", filename),
            ];
            let filePath = null;
            for (let i = 0; i < candidates.length; i++) {
                if (fs.existsSync(candidates[i])) {
                    filePath = candidates[i];
                    break;
                }
            }
            if (!filePath) {
                return { ok: false, error: "Map JSON not found: " + filename };
            }
            const raw = fs.readFileSync(filePath, "utf8");
            const mapJson = JSON.parse(raw);
            const width = Number(mapJson.width || 0);
            const height = Number(mapJson.height || 0);
            const data = Array.isArray(mapJson.data) ? mapJson.data : [];
            const size = width * height;

            const tilesetId = Number(mapJson.tilesetId || 0);
            const tileset =
                typeof $dataTilesets !== "undefined" &&
                Array.isArray($dataTilesets) &&
                $dataTilesets[tilesetId]
                    ? $dataTilesets[tilesetId]
                    : null;
            const flags = tileset && Array.isArray(tileset.flags) ? tileset.flags : null;

            // Encode each tile's 4-direction blocked bitmask as single hex char '0'-'f'
            // bits: 0x1=down, 0x2=left, 0x4=right, 0x8=up; 0xf=fully blocked/wall
            const HEX = "0123456789abcdef";
            const tiles = new Array(size);
            for (let i = 0; i < size; i++) {
                let mask = 0x0f;
                if (flags) {
                    let decided = false;
                    for (let z = 3; z >= 0; z--) {
                        const tileId = data[z * size + i] || 0;
                        if (tileId === 0) continue;
                        const flag = flags[tileId] || 0;
                        if ((flag & 0x10) !== 0) continue; // star tile
                        mask = flag & 0x0f;
                        decided = true;
                        break;
                    }
                    if (!decided) mask = 0x0f;
                } else {
                    const layer0 = data[i] || 0;
                    const layer1 = data[size + i] || 0;
                    mask = layer0 > 0 || layer1 > 0 ? 0x00 : 0x0f;
                }
                tiles[i] = HEX[mask];
            }

            function extractListRewards(list, depth, visitedCommon, ceName) {
                const found = [];
                if (!Array.isArray(list)) return found;
                for (let c = 0; c < list.length; c++) {
                    const cmd = list[c];
                    if (!cmd || !Array.isArray(cmd.parameters)) continue;
                    const p = cmd.parameters;
                    if (cmd.code === 125 && Number(p[0]) === 0) {
                        const val = Number(p[1]) === 0 ? Number(p[2] || 0) : null;
                        found.push(val !== null ? val + "G" : "Gold");
                    } else if (cmd.code === 126 && Number(p[1]) === 0) {
                        const itemId = Number(p[0] || 0);
                        const db = typeof $dataItems !== "undefined" && Array.isArray($dataItems) ? $dataItems[itemId] : null;
                        const nm = db && db.name ? String(db.name).trim() : "Item#" + itemId;
                        const qty = Number(p[2]) === 0 ? Number(p[3] || 1) : null;
                        found.push(qty !== null && qty > 1 ? nm + " x" + qty : nm);
                    } else if (cmd.code === 127 && Number(p[1]) === 0) {
                        const wpId = Number(p[0] || 0);
                        const db = typeof $dataWeapons !== "undefined" && Array.isArray($dataWeapons) ? $dataWeapons[wpId] : null;
                        const nm = db && db.name ? String(db.name).trim() : "Weapon#" + wpId;
                        const qty = Number(p[2]) === 0 ? Number(p[3] || 1) : null;
                        found.push(qty !== null && qty > 1 ? nm + " x" + qty : nm);
                    } else if (cmd.code === 128 && Number(p[1]) === 0) {
                        const arId = Number(p[0] || 0);
                        const db = typeof $dataArmors !== "undefined" && Array.isArray($dataArmors) ? $dataArmors[arId] : null;
                        const nm = db && db.name ? String(db.name).trim() : "Armor#" + arId;
                        const qty = Number(p[2]) === 0 ? Number(p[3] || 1) : null;
                        found.push(qty !== null && qty > 1 ? nm + " x" + qty : nm);
                    } else if (cmd.code === 117 && depth < 4) {
                        const ceId = Number(p[0] || 0);
                        if (
                            ceId > 0 &&
                            !visitedCommon[ceId] &&
                            typeof $dataCommonEvents !== "undefined" &&
                            Array.isArray($dataCommonEvents) &&
                            $dataCommonEvents[ceId] &&
                            Array.isArray($dataCommonEvents[ceId].list)
                        ) {
                            visitedCommon[ceId] = true;
                            const nextCeName = $dataCommonEvents[ceId].name ? String($dataCommonEvents[ceId].name).trim() : "";
                            const sub = extractListRewards($dataCommonEvents[ceId].list, depth + 1, visitedCommon, nextCeName);
                            for (let s = 0; s < sub.length; s++) {
                                found.push(sub[s]);
                            }
                        }
                    } else if (cmd.code === 355 || cmd.code === 655) {
                        const line = String(p[0] || "");
                        if (/gainItem|gainGold|addItem|getItem/i.test(line)) {
                            const goldM = line.match(/gainGold\s*\(\s*(\d+)/i);
                            const itemM = line.match(/\$dataItems\s*\[\s*(\d+)\s*\]/);
                            const wpM = line.match(/\$dataWeapons\s*\[\s*(\d+)\s*\]/);
                            const arM = line.match(/\$dataArmors\s*\[\s*(\d+)\s*\]/);
                            if (goldM) {
                                found.push(goldM[1] + "G");
                            } else if (itemM && typeof $dataItems !== "undefined" && Array.isArray($dataItems) && $dataItems[Number(itemM[1])]) {
                                found.push(String($dataItems[Number(itemM[1])].name || ("Item#" + itemM[1])).trim());
                            } else if (wpM && typeof $dataWeapons !== "undefined" && Array.isArray($dataWeapons) && $dataWeapons[Number(wpM[1])]) {
                                found.push(String($dataWeapons[Number(wpM[1])].name || ("Weapon#" + wpM[1])).trim());
                            } else if (arM && typeof $dataArmors !== "undefined" && Array.isArray($dataArmors) && $dataArmors[Number(arM[1])]) {
                                found.push(String($dataArmors[Number(arM[1])].name || ("Armor#" + arM[1])).trim());
                            } else {
                                found.push(ceName || "Item/Loot");
                            }
                        }
                    } else if (cmd.code === 356 || cmd.code === 357) {
                        const rawCmd = p.map((x) => (typeof x === "string" ? x : JSON.stringify(x || ""))).join(" ");
                        if (/gain.?item|get.?item|add.?item|gain.?gold|treasure|loot|chest|drop|アイテム取得|入手|獲得/i.test(rawCmd)) {
                            found.push(ceName || "Item/Loot");
                        }
                    }
                }
                return found;
            }

            function extractPageRewards(page) {
                if (!page || !Array.isArray(page.list)) return [];
                if (Number(page.trigger) === 4) return []; // skip parallel background controller events
                return extractListRewards(page.list, 0, {}, "");
            }

            const isCurrentMap =
                typeof $gameMap !== "undefined" &&
                $gameMap &&
                typeof $gameMap.mapId === "function" &&
                $gameMap.mapId() === id;

            const events = [];
            if (Array.isArray(mapJson.events)) {
                for (let i = 1; i < mapJson.events.length; i++) {
                    const ev = mapJson.events[i];
                    if (!ev) continue;

                    const liveEv =
                        isCurrentMap && typeof $gameMap.event === "function"
                            ? $gameMap.event(ev.id)
                            : null;

                    let sourceEv = ev;
                    if (liveEv && typeof liveEv.event === "function") {
                        const resolved = liveEv.event();
                        if (resolved && Array.isArray(resolved.pages)) {
                            sourceEv = resolved;
                        }
                    } else if (
                        !isCurrentMap &&
                        typeof $dataTemplateEvents !== "undefined" &&
                        Array.isArray($dataTemplateEvents) &&
                        ev.note
                    ) {
                        const teMatch = String(ev.note).match(/<TE:([^>]+)>/i);
                        if (teMatch && teMatch[1]) {
                            const key = teMatch[1].trim();
                            const numId = Number(key);
                            let tmpl = null;
                            if (Number.isFinite(numId) && numId > 0 && $dataTemplateEvents[numId]) {
                                tmpl = $dataTemplateEvents[numId];
                            } else {
                                for (let tIdx = 1; tIdx < $dataTemplateEvents.length; tIdx++) {
                                    const cand = $dataTemplateEvents[tIdx];
                                    if (cand && cand.name && String(cand.name).trim() === key) {
                                        tmpl = cand;
                                        break;
                                    }
                                }
                            }
                            if (tmpl && Array.isArray(tmpl.pages)) {
                                sourceEv = tmpl;
                            }
                        }
                    }

                    let isTransfer = false;
                    let isHidden = false;
                    const rewardSet = {};
                    const rewards = [];
                    if (Array.isArray(sourceEv.pages)) {
                        for (let p = 0; p < sourceEv.pages.length; p++) {
                            const page = sourceEv.pages[p];
                            if (!page) continue;
                            if (Array.isArray(page.list)) {
                                for (let c = 0; c < page.list.length; c++) {
                                    if (page.list[c] && page.list[c].code === 201) {
                                        isTransfer = true;
                                        break;
                                    }
                                }
                            }
                            const pageRewards = extractPageRewards(page);
                            if (pageRewards.length > 0) {
                                const img = page.image;
                                const noGraphic = !img || (!img.characterName && !img.tileId);
                                if (noGraphic) {
                                    isHidden = true;
                                }
                                for (let r = 0; r < pageRewards.length; r++) {
                                    const label = pageRewards[r];
                                    if (!rewardSet[label] && rewards.length < 4) {
                                        rewardSet[label] = true;
                                        rewards.push(label);
                                    }
                                }
                            }
                        }
                    }

                    const hasReward = rewards.length > 0;
                    let isClaimed = false;
                    let evX = Number(ev.x || 0);
                    let evY = Number(ev.y || 0);

                    if (isCurrentMap && typeof $gameMap.event === "function") {
                        if (liveEv) {
                            if (typeof liveEv.x === "number") evX = liveEv.x;
                            if (typeof liveEv.y === "number") evY = liveEv.y;
                            if (hasReward && typeof liveEv.page === "function") {
                                const activePage = liveEv.page();
                                if (!activePage || extractPageRewards(activePage).length === 0) {
                                    isClaimed = true;
                                }
                            }
                        } else if (hasReward) {
                            isClaimed = true;
                        }
                    } else if (
                        hasReward &&
                        typeof $gameSelfSwitches !== "undefined" &&
                        $gameSelfSwitches &&
                        typeof $gameSelfSwitches.value === "function" &&
                        Array.isArray(sourceEv.pages) &&
                        sourceEv.pages.length > 1
                    ) {
                        for (let p = sourceEv.pages.length - 1; p >= 0; p--) {
                            const page = sourceEv.pages[p];
                            const cond = page && page.conditions;
                            if (
                                cond &&
                                cond.selfSwitchValid &&
                                !cond.switch1Valid &&
                                !cond.switch2Valid &&
                                !cond.variableValid &&
                                !cond.itemValid &&
                                !cond.actorValid &&
                                $gameSelfSwitches.value([id, ev.id, cond.selfSwitchCh])
                            ) {
                                if (extractPageRewards(page).length === 0) {
                                    isClaimed = true;
                                }
                                break;
                            }
                        }
                    }

                    events.push({
                        id: ev.id,
                        name: ev.name ? String(ev.name).trim() : "",
                        x: evX,
                        y: evY,
                        isTransfer,
                        hasReward,
                        isHidden,
                        isClaimed,
                        rewards,
                    });
                }
            }

            return {
                ok: true,
                id,
                width,
                height,
                tilesFormat: "hex4",
                tiles: tiles.join(""),
                events,
            };
        } catch (err) {
            return { ok: false, error: String(err) };
        }
    }

    function handleAction(payload) {
        const type = payload && payload.type;
        if (!type) return { ok: false, error: "Missing action type" };
        if (!isGameReady() && type !== "ping") {
            return { ok: false, error: "Game save is not loaded yet." };
        }

        switch (type) {
            case "ping":
                return { ok: true };

            case "add_gold": {
                const amount = Number(payload.amount || 0);
                if (!Number.isFinite(amount)) return { ok: false, error: "Invalid amount" };
                $gameParty.gainGold(Math.trunc(amount));
                return { ok: true, gold: $gameParty.gold() };
            }

            case "set_gold": {
                const target = Math.max(0, Math.trunc(Number(payload.amount || 0)));
                const diff = target - $gameParty.gold();
                $gameParty.gainGold(diff);
                return { ok: true, gold: $gameParty.gold() };
            }

            case "heal_party": {
                $gameParty.members().forEach((actor) => {
                    if (actor && typeof actor.recoverAll === "function") {
                        actor.recoverAll();
                    }
                });
                return { ok: true };
            }

            case "set_noclip": {
                state.noClip = Boolean(payload.value);
                $gamePlayer.setThrough(state.noClip);
                return { ok: true, noClip: state.noClip };
            }

            case "set_god_mode": {
                state.godMode = Boolean(payload.value);
                return { ok: true, godMode: state.godMode };
            }

            case "set_no_encounter": {
                state.noEncounter = Boolean(payload.value);
                return { ok: true, noEncounter: state.noEncounter };
            }

            case "set_move_speed": {
                const speed = payload.value;
                if (speed === null || speed === undefined || Number(speed) === 0) {
                    state.lockedMoveSpeed = null;
                } else {
                    const num = Math.max(1, Math.min(8, Number(speed)));
                    state.lockedMoveSpeed = num;
                    $gamePlayer.setMoveSpeed(num);
                }
                return {
                    ok: true,
                    moveSpeed: state.lockedMoveSpeed !== null ? state.lockedMoveSpeed : $gamePlayer.moveSpeed(),
                    moveSpeedLocked: state.lockedMoveSpeed !== null,
                };
            }

            case "set_game_speed": {
                const mult = Math.max(1, Math.min(5, Math.trunc(Number(payload.value || 1))));
                state.gameSpeed = mult;
                return { ok: true, gameSpeed: state.gameSpeed };
            }

            case "open_save": {
                if (typeof SceneManager !== "undefined" && typeof Scene_Save !== "undefined") {
                    SceneManager.push(Scene_Save);
                    return { ok: true };
                }
                return { ok: false, error: "Scene_Save unavailable" };
            }

            case "battle_win": {
                if (!isInBattle() || typeof $gameTroop === "undefined") {
                    return { ok: false, error: "Not in battle" };
                }
                $gameTroop.aliveMembers().forEach((enemy) => {
                    enemy.setHp(0);
                    if (typeof enemy.performCollapse === "function") enemy.performCollapse();
                });
                if (typeof BattleManager !== "undefined" && typeof BattleManager.checkBattleEnd === "function") {
                    BattleManager.checkBattleEnd();
                }
                return { ok: true };
            }

            case "battle_escape": {
                if (!isInBattle() || typeof BattleManager === "undefined") {
                    return { ok: false, error: "Not in battle" };
                }
                if (typeof BattleManager.processAbort === "function") {
                    BattleManager.processAbort();
                    return { ok: true };
                }
                return { ok: false, error: "Escape unavailable" };
            }

            case "enemy_hp_1": {
                if (!isInBattle() || typeof $gameTroop === "undefined") {
                    return { ok: false, error: "Not in battle" };
                }
                $gameTroop.aliveMembers().forEach((enemy) => {
                    enemy.setHp(1);
                });
                return { ok: true };
            }

            case "edit_actor": {
                const actorId = Math.trunc(Number(payload.id || 0));
                const actor = typeof $gameActors !== "undefined" ? $gameActors.actor(actorId) : null;
                if (!actor) return { ok: false, error: "Actor not found" };

                if (payload.level !== undefined && Number.isFinite(Number(payload.level))) {
                    const targetLv = Math.max(1, Math.min(actor.maxLevel ? actor.maxLevel() : 99, Math.trunc(Number(payload.level))));
                    if (typeof actor.changeLevel === "function") {
                        actor.changeLevel(targetLv, false);
                    }
                }
                if (payload.exp !== undefined && Number.isFinite(Number(payload.exp))) {
                    const targetExp = Math.max(0, Math.trunc(Number(payload.exp)));
                    if (typeof actor.changeExp === "function") {
                        actor.changeExp(targetExp, false);
                    }
                }

                // Param indices: 0=mhp, 1=mmp, 2=atk, 3=def, 4=mat, 5=mdf, 6=agi, 7=luk
                const paramMap = [
                    ["mhp", 0],
                    ["mmp", 1],
                    ["atk", 2],
                    ["def", 3],
                    ["mat", 4],
                    ["mdf", 5],
                    ["agi", 6],
                    ["luk", 7],
                ];
                paramMap.forEach(([key, idx]) => {
                    if (payload[key] !== undefined && Number.isFinite(Number(payload[key]))) {
                        const desired = Math.max(1, Math.trunc(Number(payload[key])));
                        const current = actor.param(idx);
                        const delta = desired - current;
                        if (delta !== 0 && typeof actor.addParam === "function") {
                            actor.addParam(idx, delta);
                        }
                    }
                });
                if (payload.hp !== undefined && Number.isFinite(Number(payload.hp))) {
                    const targetHp = Math.max(1, Math.min(actor.mhp, Math.trunc(Number(payload.hp))));
                    if (typeof actor.setHp === "function") actor.setHp(targetHp);
                }
                if (payload.mp !== undefined && Number.isFinite(Number(payload.mp))) {
                    const targetMp = Math.max(0, Math.min(actor.mmp, Math.trunc(Number(payload.mp))));
                    if (typeof actor.setMp === "function") actor.setMp(targetMp);
                }
                actor.refresh();
                return { ok: true };
            }

            case "set_actor_prop": {
                const actorId = Math.trunc(Number(payload.id || 0));
                const key = String(payload.key || "");
                const value = Number(payload.value);
                const actor = typeof $gameActors !== "undefined" ? $gameActors.actor(actorId) : null;
                if (!actor || !key || BUILTIN_ACTOR_KEYS.has(key) || !Number.isFinite(value)) {
                    return { ok: false, error: "Invalid actor property" };
                }
                actor[key] = value;
                if (typeof actor.refresh === "function") actor.refresh();
                return { ok: true, id: actorId, key, value };
            }

            case "gain_item": {
                const category = payload.category;
                const id = Math.trunc(Number(payload.id || 0));
                const amount = Math.trunc(Number(payload.amount || 0));
                let source = null;
                if (category === "items") source = $dataItems;
                else if (category === "weapons") source = $dataWeapons;
                else if (category === "armors") source = $dataArmors;
                const item = Array.isArray(source) ? source[id] : null;
                if (!item) return { ok: false, error: "Item not found" };
                $gameParty.gainItem(item, amount);
                return { ok: true, id, qty: $gameParty.numItems(item) };
            }

            case "gain_all_items": {
                const category = payload.category;
                const amount = Math.max(1, Math.min(99, Math.trunc(Number(payload.amount || 10))));
                let source = null;
                if (category === "items") source = $dataItems;
                else if (category === "weapons") source = $dataWeapons;
                else if (category === "armors") source = $dataArmors;
                if (!Array.isArray(source)) return { ok: false, error: "Invalid category" };
                let count = 0;
                for (let i = 1; i < source.length; i++) {
                    const item = source[i];
                    if (item && item.name && String(item.name).trim()) {
                        $gameParty.gainItem(item, amount);
                        count++;
                    }
                }
                return { ok: true, count };
            }

            case "teleport": {
                const mapId = Math.max(1, Math.trunc(Number(payload.mapId || 1)));
                const rawX = payload.x !== undefined && payload.x !== null ? payload.x : 1;
                const rawY = payload.y !== undefined && payload.y !== null ? payload.y : 1;
                const x = Math.max(0, Math.trunc(Number(rawX)));
                const y = Math.max(0, Math.trunc(Number(rawY)));
                if (isInBattle()) {
                    return { ok: false, error: "Cannot teleport during battle" };
                }
                $gamePlayer.reserveTransfer(mapId, x, y, 0, 0);
                return { ok: true, mapId, x, y };
            }

            case "get_switch": {
                const id = Math.max(1, Math.trunc(Number(payload.id || 1)));
                const name =
                    typeof $dataSystem !== "undefined" &&
                    $dataSystem &&
                    Array.isArray($dataSystem.switches) &&
                    $dataSystem.switches[id]
                        ? String($dataSystem.switches[id])
                        : "";
                return { ok: true, id, name, value: Boolean($gameSwitches.value(id)) };
            }

            case "set_switch": {
                const id = Math.max(1, Math.trunc(Number(payload.id || 1)));
                const value = Boolean(payload.value);
                $gameSwitches.setValue(id, value);
                return { ok: true, id, value: Boolean($gameSwitches.value(id)) };
            }

            case "get_variable": {
                const id = Math.max(1, Math.trunc(Number(payload.id || 1)));
                const name =
                    typeof $dataSystem !== "undefined" &&
                    $dataSystem &&
                    Array.isArray($dataSystem.variables) &&
                    $dataSystem.variables[id]
                        ? String($dataSystem.variables[id])
                        : "";
                return { ok: true, id, name, value: $gameVariables.value(id) };
            }

            case "set_variable": {
                const id = Math.max(1, Math.trunc(Number(payload.id || 1)));
                const value = payload.value;
                $gameVariables.setValue(id, value);
                return { ok: true, id, value: $gameVariables.value(id) };
            }

            case "unstuck_event": {
                if (typeof $gameMap !== "undefined" && $gameMap) {
                    if ($gameMap._interpreter && typeof $gameMap._interpreter.clear === "function") {
                        $gameMap._interpreter.clear();
                    }
                    if (typeof $gameMap.events === "function") {
                        const evs = $gameMap.events();
                        for (let i = 0; i < evs.length; i++) {
                            if (evs[i] && typeof evs[i].unlock === "function") {
                                evs[i].unlock();
                            }
                        }
                    }
                }
                if (typeof $gameMessage !== "undefined" && $gameMessage && typeof $gameMessage.clear === "function") {
                    $gameMessage.clear();
                }
                if (typeof $gamePlayer !== "undefined" && $gamePlayer) {
                    $gamePlayer._moveRouteForcing = false;
                    $gamePlayer._waitCount = 0;
                    if (typeof $gamePlayer.setMoveSpeed === "function" && state.lockedMoveSpeed !== null) {
                        $gamePlayer.setMoveSpeed(state.lockedMoveSpeed);
                    }
                }
                if (typeof $gameScreen !== "undefined" && $gameScreen) {
                    if (typeof $gameScreen._brightness === "number" && $gameScreen._brightness < 255) {
                        if (typeof $gameScreen.startFadeIn === "function") {
                            $gameScreen.startFadeIn(1);
                        }
                        $gameScreen._brightness = 255;
                    }
                }
                return { ok: true };
            }

            case "learn_skill": {
                const actorId = Math.trunc(Number(payload.actorId || 0));
                const skillId = Math.trunc(Number(payload.skillId || 0));
                const actor = typeof $gameActors !== "undefined" ? $gameActors.actor(actorId) : null;
                if (!actor || skillId < 1) return { ok: false, error: "Invalid actor or skill" };
                if (typeof actor.learnSkill === "function") {
                    actor.learnSkill(skillId);
                }
                if (typeof actor.refresh === "function") actor.refresh();
                return {
                    ok: true,
                    actorId,
                    skillId,
                    learned: typeof actor.isLearnedSkill === "function" ? Boolean(actor.isLearnedSkill(skillId)) : true,
                };
            }

            case "forget_skill": {
                const actorId = Math.trunc(Number(payload.actorId || 0));
                const skillId = Math.trunc(Number(payload.skillId || 0));
                const actor = typeof $gameActors !== "undefined" ? $gameActors.actor(actorId) : null;
                if (!actor || skillId < 1) return { ok: false, error: "Invalid actor or skill" };
                if (typeof actor.forgetSkill === "function") {
                    actor.forgetSkill(skillId);
                }
                if (typeof actor.refresh === "function") actor.refresh();
                return {
                    ok: true,
                    actorId,
                    skillId,
                    learned: typeof actor.isLearnedSkill === "function" ? Boolean(actor.isLearnedSkill(skillId)) : false,
                };
            }

            default:
                return { ok: false, error: `Unknown action: ${type}` };
        }
    }

    function getSkills(actorId) {
        if (!isGameReady()) return { ok: false, error: "Game save is not loaded yet." };
        const id = Math.trunc(Number(actorId || 1));
        const actor = typeof $gameActors !== "undefined" ? $gameActors.actor(id) : null;
        if (!actor) return { ok: false, error: "Actor not found" };
        const skills = [];
        if (typeof $dataSkills !== "undefined" && Array.isArray($dataSkills)) {
            for (let i = 1; i < $dataSkills.length; i++) {
                const sk = $dataSkills[i];
                if (!sk || !sk.name || !String(sk.name).trim()) continue;
                const learned = typeof actor.isLearnedSkill === "function" ? Boolean(actor.isLearnedSkill(sk.id)) : false;
                const has = typeof actor.hasSkill === "function" ? Boolean(actor.hasSkill(sk.id)) : learned;
                skills.push({
                    id: sk.id,
                    name: String(sk.name).trim(),
                    mpCost: Number(sk.mpCost || 0),
                    tpCost: Number(sk.tpCost || 0),
                    learned,
                    addedByTrait: !learned && has,
                });
            }
        }
        return { ok: true, actorId: id, skills };
    }

    function sendJson(res, statusCode, data) {
        const body = JSON.stringify(data);
        res.writeHead(statusCode, {
            "Content-Type": "application/json; charset=utf-8",
            "Content-Length": Buffer.byteLength(body),
        });
        res.end(body);
    }

    try {
        if (window.__deckyRpgmBridgeServer) {
            return;
        }

        const http = require("http");
        const urlMod = require("url");
        const server = http.createServer((req, res) => {
            const parsedUrl = urlMod.parse(req.url || "/", true);
            const pathname = parsedUrl.pathname || "/";
            const query = parsedUrl.query || {};

            if (req.method === "GET") {
                try {
                    if (pathname === "/status") return sendJson(res, 200, getStatus());
                    if (pathname === "/party") return sendJson(res, 200, getParty());
                    if (pathname === "/maps") return sendJson(res, 200, getMaps());
                    if (pathname === "/mapdata") {
                        const mid = query.id !== undefined ? Number(query.id) : 1;
                        return sendJson(res, 200, getMapData(mid));
                    }
                    if (pathname === "/switches") return sendJson(res, 200, getSwitchesList());
                    if (pathname === "/variables") {
                        const valParam = query.value !== undefined ? String(query.value) : null;
                        const allParam = String(query.all || "") === "1";
                        return sendJson(res, 200, getVariablesList(valParam, allParam));
                    }
                    if (pathname === "/catalog") {
                        const cat = query.type ? String(query.type) : "items";
                        return sendJson(res, 200, getCatalog(cat));
                    }
                    if (pathname === "/skills") {
                        const aid = query.actorId !== undefined ? Number(query.actorId) : 1;
                        return sendJson(res, 200, getSkills(aid));
                    }
                } catch (err) {
                    return sendJson(res, 500, { ok: false, error: String(err) });
                }
            }

            if (req.method === "POST" && pathname === "/action") {
                let raw = "";
                req.on("data", (chunk) => {
                    raw += chunk;
                    if (raw.length > 1024 * 64) {
                        req.destroy();
                    }
                });
                req.on("end", () => {
                    try {
                        const payload = raw ? JSON.parse(raw) : {};
                        const result = handleAction(payload);
                        sendJson(res, result.ok ? 200 : 400, result);
                    } catch (err) {
                        sendJson(res, 400, { ok: false, error: String(err) });
                    }
                });
                return;
            }

            sendJson(res, 404, { ok: false, error: "Not found" });
        });

        server.on("error", (err) => {
            console.warn("[DeckyRPGMBridge] server error:", err);
        });

        server.listen(PORT, HOST, () => {
            window.__deckyRpgmBridgeServer = server;
            console.log(`[DeckyRPGMBridge] listening on http://${HOST}:${PORT}`);
        });
    } catch (err) {
        console.warn("[DeckyRPGMBridge] init failed:", err);
    }
})();

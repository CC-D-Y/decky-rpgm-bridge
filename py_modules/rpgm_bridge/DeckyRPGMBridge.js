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
        // Not running in NW.js / Node.js context
        return;
    }

    const PORT = 45910;
    const HOST = "127.0.0.1";

    const state = {
        godMode: false,
        noClip: false,
        noEncounter: false,
        lockedMoveSpeed: null,
    };

    // Guard hooks (idempotent)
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

    if (typeof Game_Actor !== "undefined") {
        const _Game_Actor_gainHp = Game_Actor.prototype.gainHp;
        Game_Actor.prototype.gainHp = function (value) {
            if (state.godMode && value < 0) return;
            return _Game_Actor_gainHp.call(this, value);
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

    function getStatus() {
        if (!isGameReady()) {
            return {
                ok: true,
                connected: true,
                inGame: false,
                engine: typeof Utils !== "undefined" && Utils.RPGMAKER_NAME ? Utils.RPGMAKER_NAME : "MV/MZ",
            };
        }

        const engine = typeof Utils !== "undefined" && Utils.RPGMAKER_NAME ? Utils.RPGMAKER_NAME : "MV/MZ";
        return {
            ok: true,
            connected: true,
            inGame: true,
            engine,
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
        };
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
                if (speed === null || speed === undefined || speed === 0) {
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

            case "open_save": {
                if (typeof SceneManager !== "undefined" && typeof Scene_Save !== "undefined") {
                    SceneManager.push(Scene_Save);
                    return { ok: true };
                }
                return { ok: false, error: "Scene_Save unavailable" };
            }

            case "get_switch": {
                const id = Math.trunc(Number(payload.id || 1));
                return { ok: true, id, value: Boolean($gameSwitches.value(id)) };
            }

            case "set_switch": {
                const id = Math.trunc(Number(payload.id || 1));
                const value = Boolean(payload.value);
                $gameSwitches.setValue(id, value);
                return { ok: true, id, value: Boolean($gameSwitches.value(id)) };
            }

            case "get_variable": {
                const id = Math.trunc(Number(payload.id || 1));
                return { ok: true, id, value: $gameVariables.value(id) };
            }

            case "set_variable": {
                const id = Math.trunc(Number(payload.id || 1));
                const value = payload.value;
                $gameVariables.setValue(id, value);
                return { ok: true, id, value: $gameVariables.value(id) };
            }

            default:
                return { ok: false, error: `Unknown action: ${type}` };
        }
    }

    function sendJson(res, statusCode, data) {
        const body = JSON.stringify(data);
        res.writeHead(statusCode, {
            "Content-Type": "application/json; charset=utf-8",
            "Content-Length": Buffer.byteLength(body),
            "Access-Control-Allow-Origin": "*",
        });
        res.end(body);
    }

    try {
        // Avoid spawning duplicate servers on reload
        if (window.__deckyRpgmBridgeServer) {
            return;
        }

        const http = require("http");
        const server = http.createServer((req, res) => {
            if (req.method === "GET" && req.url === "/status") {
                try {
                    sendJson(res, 200, getStatus());
                } catch (err) {
                    sendJson(res, 500, { ok: false, error: String(err) });
                }
                return;
            }

            if (req.method === "POST" && req.url === "/action") {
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

import { addEventListener, removeEventListener, toaster } from "@decky/api";
import { isNonRaGame, isRaGame } from "./raGame";
import { steamStillLaunching } from "./steam/launching";
import { runningAppId } from "./steam/runningApp";
import { SHORTCUT_APP_TYPE } from "./steam/shortcuts";
import { readSteamPads } from "./steamControllers";
import {
    applyProfiles,
    clearProfiles,
    closeCloudSync,
    inTime,
    openCloudSync,
    readSource,
    steamAccountId,
    TimedOut,
    type PadProfile
} from "./steamInputProfile";

import {
    checkCurrentGame,
    dolphinMappingPlayStarted,
    multiplayerClearRestore,
    multiplayerLaunchEnded,
    multiplayerLaunchHeld,
    multiplayerLaunchStarted,
    multiplayerLog,
    multiplayerNoteProfiles,
    multiplayerNoteRename,
    multiplayerPrepareLaunch,
    multiplayerPreparePlay,
    multiplayerRestoreRecord,
    multiplayerRunningApp,
    multiplayerStart,
    multiplayerStartCancel,
    noteGamePlayed,
    noteRunningGame,
    refreshCurrentGame,
    saveBackupsPlayEnded,
    saveBackupsPlayStarted,
    streamPadSwap
} from "../api";
import { getCurrentLanguage, t } from "../locales";
import type { InputProfileNote, MultiplayerRestoreRecord, Payload, PlayChoice } from "../types";

import { showNetplaySteps } from "../components/multiplayer/NetplayStepsModal";
import { showMultiplayerProblem } from "../components/multiplayer/ProblemModal";
import { currentGameMovedSince, noteCurrentGameRefreshed } from "./currentGameCheck";
import { keepBuiltInLast, stopBuiltInLast } from "./builtInLast";
import { LAUNCH_SOURCE } from "./emulatorShortcuts";
import { logError } from "./errors";
import { noteSetsLearned, noteUpdatedSets } from "./liveSets";
import { START_SOUND_MS, playStart } from "./lobbySounds";
import { multiplayerChoices } from "./multiplayerChoices";
import { logMultiplayer, multiplayerRoomMarker, pressMultiplayerReady, subscribeMultiplayerRoom } from "./multiplayerRoomState";

const SESSION_EVENT = "multiplayer_session";
const CURRENT_GAME_EVENT = "cheevodeck_current_game";
const OPTIONS_WAIT_MS = 5000;
const READ_WAIT_MS = 3000;
const NAME_WAIT_MS = 3000;
const NAME_POLL_MS = 100;
const FOLLOW_AFTER_MS = 16000;
const STARTED_LOOK_MS = 2000;
const PLAY_FOLLOW_EVERY_MS = 30000;
const PLAY_FOLLOW_FOR_MS = 180000;
const NO_ACHIEVEMENTS = ["rmg", "melonds", "azahar", "eden", "xemu"];
const PLAY_START_WAIT_MS = 60000;
const HELD_LOOK_MS = 5000;
const STEAM_INPUT_ON = 2;
const NAME_SUFFIX = " (CheevoDeck)";
const DERIVE_SYNC_MS = 2000;
const CLEAR_SYNC_MS = 5000;

export type MultiplayerSessionSnapshot = {
    appid: number;
    running: boolean;
    failure: string;
    failureSeq: number;
};

export type RunningSnapshot = {
    appid: number;
    playedGameId: number;
};

export type MultiplayerLaunchResult = {
    ok: boolean;
    error?: string;
    gate?: string;
    detail?: Record<string, string>;
    round?: number;
};

let launched: MultiplayerRestoreRecord | null = null;
const PAD_ORDER_MS = 2000;
let snapshot: MultiplayerSessionSnapshot = { appid: 0, running: false, failure: "", failureSeq: 0 };
let launching = false;
let fanfareEndsAt = 0;
let fanfareFor = "";
let startedFor = "";
let followTimer = 0;
let registered = false;
let stopRoomWatch: (() => void) | null = null;
const listeners = new Set<() => void>();
let lifetimeHandle: { unregister(): void } | null = null;
let played: MultiplayerRestoreRecord | null = null;
let playedRunning = false;
let playStartTimer = 0;
let running: RunningSnapshot = { appid: 0, playedGameId: 0 };
let roundGameId = 0;
type PlayFollow = { appid: number; kind: string; follows: boolean; timer: number; started: boolean };
let playFollow: PlayFollow | null = null;
let playBackupAppid = 0;
const runningListeners = new Set<() => void>();

function publish(next: Partial<MultiplayerSessionSnapshot>) {
    snapshot = { ...snapshot, ...next };
    for (const listener of listeners) {
        listener();
    }
}

export function subscribeMultiplayerSession(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function multiplayerSessionSnapshot(): MultiplayerSessionSnapshot {
    return snapshot;
}

function publishRunning(next: Partial<RunningSnapshot>) {
    if ((next.appid ?? running.appid) === running.appid && (next.playedGameId ?? running.playedGameId) === running.playedGameId) {
        return;
    }
    running = { ...running, ...next };
    for (const listener of runningListeners) {
        listener();
    }
}

export function subscribeRunningApp(listener: () => void): () => void {
    runningListeners.add(listener);
    return () => {
        runningListeners.delete(listener);
    };
}

export function runningAppSnapshot(): RunningSnapshot {
    return running;
}

function publishFailure(failure: string) {
    publish({ failure, failureSeq: snapshot.failureSeq + 1 });
}

export function otherGameRunning(): boolean {
    const running = runningAppId();
    return running > 0 && running !== snapshot.appid;
}

export function anyGameRunning(): boolean {
    return runningAppId() > 0 || playStarting();
}

function playStarting(): boolean {
    return played !== null && !playedRunning;
}

function roundStarting(): boolean {
    return launched !== null && snapshot.appid === launched.appid && !snapshot.running;
}

export function launchInFlight(): boolean {
    return launching || playStarting() || roundStarting();
}

function readLaunchOptions(appid: number): Promise<string | null> {
    return new Promise((resolve) => {
        let done = false;
        let handle: { unregister(): void } | null = null;
        const finish = (value: string | null) => {
            if (done) {
                return;
            }
            done = true;
            window.clearTimeout(timer);
            handle?.unregister();
            resolve(value);
        };
        const timer = window.setTimeout(() => {
            finish(appDetailsStore.GetAppDetails(appid)?.strLaunchOptions ?? null);
        }, READ_WAIT_MS);
        handle = SteamClient.Apps.RegisterForAppDetails(appid, (details) => {
            if (details) {
                finish(details.strLaunchOptions ?? "");
            }
        });
        if (done) {
            handle.unregister();
        }
    });
}

function writeAppDetail(appid: number, applied: (details: SteamAppDetails) => boolean, write: () => void): Promise<boolean> {
    return new Promise((resolve) => {
        let done = false;
        let handle: { unregister(): void } | null = null;
        const finish = (ok: boolean) => {
            if (done) {
                return;
            }
            done = true;
            window.clearTimeout(timer);
            handle?.unregister();
            resolve(ok);
        };
        const timer = window.setTimeout(() => finish(false), OPTIONS_WAIT_MS);
        handle = SteamClient.Apps.RegisterForAppDetails(appid, (details) => {
            if (details && applied(details)) {
                finish(true);
            }
        });
        if (done) {
            handle.unregister();
            return;
        }
        write();
    });
}

function writeLaunchOptions(appid: number, options: string): Promise<boolean> {
    return writeAppDetail(appid, (details) => details.strLaunchOptions === options,
        () => SteamClient.Apps.SetShortcutLaunchOptions(appid, options));
}

function readSteamInput(appid: number): number | null {
    const value = appDetailsStore.GetAppDetails(appid)?.eEnableThirdPartyControllerConfiguration;
    return typeof value === "number" ? value : null;
}

async function writeSteamInput(appid: number, value: number, why: string) {
    const written = await writeAppDetail(appid, (details) => details.eEnableThirdPartyControllerConfiguration === value,
        () => SteamClient.Apps.SetThirdPartyControllerConfiguration(appid, value));
    if (!written) {
        multiplayerLog(`dolphin pads: Steam didn't confirm Steam Input ${value} ${why} for ${appid}`)
            .catch((e) => logError("multiplayerLog", e));
    }
}

function shortcutName(appid: number): string | null {
    return appStore.GetAppOverviewByAppID(appid)?.display_name ?? null;
}

async function writeShortcutName(appid: number, name: string): Promise<boolean> {
    if (shortcutName(appid) === name) {
        return true;
    }
    SteamClient.Apps.SetShortcutName(appid, name);
    for (let waited = 0; waited < NAME_WAIT_MS; waited += NAME_POLL_MS) {
        await new Promise((resolve) => window.setTimeout(resolve, NAME_POLL_MS));
        if (shortcutName(appid) === name) {
            return true;
        }
    }
    return false;
}

function letGo(record: MultiplayerRestoreRecord) {
    if (played?.session === record.session) {
        forgetPlayed();
    }
    if (launched?.session === record.session) {
        launched = null;
        forgetRound();
    }
}

async function showTitle(record: MultiplayerRestoreRecord): Promise<boolean> {
    if (!record.renamed) {
        return false;
    }
    if (await writeShortcutName(record.appid, record.renamed)) {
        return true;
    }
    logError("multiplayer: Steam didn't confirm the game's title on the shortcut", record.appid);
    return false;
}

function steamKey(name: string): string {
    return name.trim().toLowerCase();
}

function nameTaken(appid: number, name: string): boolean {
    const key = steamKey(name);
    return appStore.allApps.some((app: { appid: number; display_name?: string; app_type: number }) => app.appid !== appid
        && app.app_type === SHORTCUT_APP_TYPE && steamKey(app.display_name ?? "") === key);
}

function pickName(appid: number, title: string): string {
    try {
        if (!nameTaken(appid, title)) {
            return title;
        }
        const suffixed = `${title}${NAME_SUFFIX}`;
        if (!nameTaken(appid, suffixed)) {
            logMultiplayer(`launch renames ${shortcutName(appid)} to ${suffixed}: another shortcut is named ${title}`);
            return suffixed;
        }
        logMultiplayer(`launch keeps the name ${shortcutName(appid)}: other shortcuts are named ${title} and ${suffixed}`);
        return "";
    }
    catch (e) {
        logMultiplayer(`launch keeps the shortcut's name: Steam's shortcut list didn't read (${e})`);
        return "";
    }
}

async function noted(call: string, reply: Promise<{ ok: boolean }>): Promise<boolean> {
    try {
        return (await inTime(call, reply)).ok === true;
    }
    catch (e) {
        logMultiplayer(e instanceof TimedOut ? `multiplayer: ${e.message}` : `multiplayer: ${call} failed (${e})`);
        return false;
    }
}

async function showTitleWithLayout(record: MultiplayerRestoreRecord, inputProfile: boolean) {
    if (record.renamed) {
        const final = pickName(record.appid, record.renamed);
        if (final !== record.renamed) {
            const saved = await noted("multiplayer_note_rename", multiplayerNoteRename(record.session, final));
            if (!saved) {
                const wanted = final ? `the name ${final}` : "the skipped rename";
                logMultiplayer(`launch keeps the name ${record.name}: the restore record didn't take ${wanted}`);
            }
            record.renamed = saved ? final : "";
        }
    }
    const account = inputProfile && record.renamed ? layoutAccount(record) : "";
    if (!account || !(await openCloudSync(DERIVE_SYNC_MS))) {
        await showTitle(record);
        return;
    }
    try {
        await carryLayouts(record, account);
    }
    finally {
        closeCloudSync();
    }
}

function layoutAccount(record: MultiplayerRestoreRecord): string {
    const account = steamAccountId();
    if (!account) {
        logMultiplayer("steam input: no signed-in Steam account read, the launch keeps Steam's lookup");
        return "";
    }
    if (steamKey(record.renamed ?? "") === steamKey(record.name ?? "")) {
        logMultiplayer(`steam input: Steam keys ${record.renamed} the same as the shortcut's own name, its layout stays as it is`);
        return "";
    }
    return account;
}

async function carryLayouts(record: MultiplayerRestoreRecord, account: string) {
    let source: PadProfile[] | null = null;
    if (shortcutName(record.appid) === record.name) {
        source = await readSource(record.appid);
    }
    else {
        logMultiplayer(`steam input: the shortcut isn't named ${record.name} any more, no layouts read`);
    }
    const renamed = await showTitle(record);
    if (!source) {
        return;
    }
    if (!renamed) {
        logMultiplayer(`steam input: Steam didn't confirm the name ${record.renamed}, no layout set`);
        return;
    }
    if (source.length === 0) {
        logMultiplayer(`steam input: no controller layouts to carry to ${record.renamed}`);
        return;
    }
    if (!(await noted("multiplayer_note_profiles", multiplayerNoteProfiles(record.session, { account, pads: source })))) {
        logMultiplayer(`steam input: the restore record didn't take the controllers, ${record.renamed} keeps Steam's lookup`);
        return;
    }
    record.profiles = { account, pads: source.map(({ serial, type, index }) => ({ serial, type, index })) };
    if (shortcutName(record.appid) !== record.renamed) {
        logMultiplayer(`steam input: the shortcut isn't named ${record.renamed} any more, no layout set`);
        return;
    }
    const applied = applyProfiles(record.appid, source);
    logMultiplayer(`steam input: ${record.renamed} takes the emulator's layout on ${applied} of ${source.length} controller(s)`);
}

async function clearLayouts(record: MultiplayerRestoreRecord, note: InputProfileNote) {
    const name = record.renamed ?? "";
    const account = steamAccountId();
    if (!account) {
        logMultiplayer(`steam input: no signed-in Steam account read, the layouts under ${name} stay`);
        return;
    }
    if (note.account !== account) {
        logMultiplayer(`steam input: the layouts under ${name} belong to another Steam account, left alone`);
        return;
    }
    if (!(await openCloudSync(CLEAR_SYNC_MS))) {
        logMultiplayer(`steam input: the layouts under ${name} stay until its next launch`);
        return;
    }
    let cleared = 0;
    try {
        cleared = await clearProfiles(record.appid, note, () => name !== "" && shortcutName(record.appid) === name);
    }
    finally {
        closeCloudSync();
    }
    logMultiplayer(`steam input: cleared ${cleared} controller layout(s) from ${name}`);
}

const restoring = new Set<string>();

async function restore(record: MultiplayerRestoreRecord) {
    if (restoring.has(record.session)) {
        return;
    }
    restoring.add(record.session);
    try {
        await restoreOnce(record);
    }
    finally {
        restoring.delete(record.session);
    }
}

async function restoreOnce(record: MultiplayerRestoreRecord) {
    const written = await writeLaunchOptions(record.appid, record.original);
    const gone = !written && shortcutName(record.appid) === null;
    if (!written && !gone) {
        logError("multiplayer: Steam didn't confirm the restored launch options", record.appid);
        letGo(record);
        return;
    }
    if (gone) {
        logError("multiplayer: the shortcut whose launch options were changed is gone, forgetting it", record.appid);
    }
    if (record.profiles) {
        await clearLayouts(record, record.profiles);
    }
    if (!gone && record.renamed && record.name && shortcutName(record.appid) === record.renamed
        && !(await writeShortcutName(record.appid, record.name))) {
        logError("multiplayer: Steam didn't confirm the shortcut's name back", record.appid);
        letGo(record);
        return;
    }
    if (!gone && typeof record.steamInput === "number" && readSteamInput(record.appid) === STEAM_INPUT_ON) {
        await writeSteamInput(record.appid, record.steamInput, "back");
    }
    try {
        await multiplayerClearRestore(record.session);
    }
    catch (e) {
        logError("multiplayerClearRestore", e);
    }
    if (launched?.session === record.session) {
        launched = null;
        forgetRound();
    }
    if (played?.session === record.session) {
        forgetPlayed();
    }
}

function forgetRound() {
    if (roundGameId) {
        roundGameId = 0;
        publishRunning({ playedGameId: 0 });
    }
}

function forgetPlayed() {
    window.clearTimeout(playStartTimer);
    played = null;
    playedRunning = false;
    publishRunning({ playedGameId: 0 });
}

export function screenSize(): string {
    const view = SteamUIStore.WindowStore?.GamepadUIMainWindowInstance?.m_BrowserWindow;
    if (!view?.screen) {
        return "";
    }
    const scale = view.devicePixelRatio || 1;
    return `${Math.round(view.screen.width * scale)}x${Math.round(view.screen.height * scale)}`;
}

export async function launchMultiplayer(appid: number, hardcore: boolean): Promise<MultiplayerLaunchResult> {
    if (launching) {
        return { ok: false, error: "busy" };
    }
    launching = true;
    try {
        return await launchOnce(appid, hardcore);
    }
    finally {
        launching = false;
    }
}

async function launchOnce(appid: number, hardcore: boolean): Promise<MultiplayerLaunchResult> {
    stopPlayFollow();
    stopBuiltInLast();
    await restoreLeftover();
    const original = await readLaunchOptions(appid);
    if (original === null) {
        return { ok: false, error: "shortcut_unread" };
    }
    const name = shortcutName(appid) ?? "";
    const steamInput = readSteamInput(appid);
    const prepared = await multiplayerPrepareLaunch(original, hardcore, screenSize(), name, steamInput);
    if (!prepared.ok || prepared.options === undefined || !prepared.session) {
        return { ok: false, error: prepared.error ?? "launch_failed", gate: prepared.gate, detail: prepared.detail };
    }
    const record: MultiplayerRestoreRecord = {
        appid, original, session: prepared.session, name: prepared.name ?? name, renamed: prepared.rename ?? "",
        steamInput: prepared.steamInput !== undefined ? steamInput : null
    };
    if (!(await writeLaunchOptions(appid, prepared.options))) {
        await restore(record);
        return { ok: false, error: "shortcut_unset" };
    }
    if (prepared.steamInput !== undefined) {
        await writeSteamInput(appid, prepared.steamInput, "for the launch");
    }
    const gameId = appStore.GetAppOverviewByAppID(appid)?.gameid;
    if (!gameId) {
        await restore(record);
        return { ok: false, error: "shortcut_gone" };
    }
    await showTitleWithLayout(record, prepared.inputProfile === true);
    launched = record;
    publish({ appid, running: false });
    const started = await multiplayerLaunchStarted();
    if (!started.ok) {
        launched = null;
        publish({ appid: 0, running: false });
        await restore(record);
        return { ok: false, error: started.error ?? "launch_failed" };
    }
    roundGameId = started.gameId ?? 0;
    if (started.builtInLast) {
        keepBuiltInLast(appid);
    }
    SteamClient.Apps.RunGame(gameId, "", -1, LAUNCH_SOURCE);
    window.setTimeout(() => void tellHeld(record), HELD_LOOK_MS);
    return { ok: true };
}

async function tellHeld(record: MultiplayerRestoreRecord) {
    if (launched !== record || snapshot.running) {
        return;
    }
    try {
        if (await steamStillLaunching(record.appid)) {
            await multiplayerLaunchHeld();
        }
    }
    catch (e) {
        logError("multiplayerLaunchHeld", e);
    }
    window.setTimeout(() => void tellHeld(record), HELD_LOOK_MS);
}

function whenGivenUp(appid: number, waiting: () => boolean, keep: (timer: number) => void, gaveUp: () => void,
    wait = PLAY_START_WAIT_MS) {
    keep(window.setTimeout(async () => {
        if (!waiting()) {
            return;
        }
        const held = await steamStillLaunching(appid);
        if (!waiting()) {
            return;
        }
        if (held) {
            whenGivenUp(appid, waiting, keep, gaveUp, HELD_LOOK_MS);
            return;
        }
        gaveUp();
    }, wait));
}

export async function playGame(gameId: number, appid: number, fallback: boolean, choice: PlayChoice = null,
    kind = "", baseId: number | null = null): Promise<MultiplayerLaunchResult> {
    if (launching) {
        return { ok: false, error: "busy" };
    }
    launching = true;
    stopBuiltInLast();
    try {
        await saveBackupsPlayStarted(gameId, choice).catch((e) => logError("play: the save backup before launch", e));
        const pads = await readSteamPads().then((found) => found?.length ?? 0, (e) => {
            logError("play: reading Steam's controllers", e);
            return 0;
        });
        const mapped = await dolphinMappingPlayStarted(gameId, choice, pads).catch((e) => {
            logError("play: the game's Dolphin mapping", e);
            return null;
        });
        if (mapped?.builtInLast) {
            keepBuiltInLast(appid);
        }
        const result = fallback || mapped?.prepare ? await playThroughEmulator(gameId, appid, choice, pads, baseId) : runShortcut(appid);
        if (result.ok) {
            void noteGamePlayed(gameId).catch((e) => logError("play: noting the game for Recent Games", e));
            stopPlayFollow();
            playBackupAppid = appid;
            const follow: PlayFollow = { appid, kind, follows: isRaGame(gameId), timer: 0, started: false };
            playFollow = follow;
            whenGivenUp(appid, () => playFollow === follow && !follow.started, (timer) => { follow.timer = timer; }, () => {
                playFollow = null;
                if (playBackupAppid === appid) {
                    endPlayed();
                }
            });
        }
        else {
            stopBuiltInLast();
            endPlayed();
        }
        return result;
    }
    finally {
        launching = false;
    }
}

function runShortcut(appid: number): MultiplayerLaunchResult {
    const gameId = appStore.GetAppOverviewByAppID(appid)?.gameid;
    if (!gameId) {
        return { ok: false, error: "shortcut_gone" };
    }
    SteamClient.Apps.RunGame(gameId, "", -1, LAUNCH_SOURCE);
    return { ok: true };
}

async function playThroughEmulator(gameId: number, appid: number, choice: PlayChoice, pads: number,
    baseId: number | null): Promise<MultiplayerLaunchResult> {
    await restoreLeftover();
    const original = await readLaunchOptions(appid);
    if (original === null) {
        return { ok: false, error: "shortcut_unread" };
    }
    const name = shortcutName(appid) ?? "";
    const steamInput = readSteamInput(appid);
    const prepared = await multiplayerPreparePlay(gameId, original, name, choice, steamInput, pads, baseId);
    if (!prepared.ok || prepared.options === undefined || !prepared.session) {
        return { ok: false, error: prepared.error ?? "launch_failed", gate: prepared.gate, detail: prepared.detail };
    }
    const record: MultiplayerRestoreRecord = {
        appid, original, session: prepared.session, play: true, name: prepared.name ?? name, renamed: prepared.rename ?? "",
        steamInput: prepared.steamInput !== undefined ? steamInput : null
    };
    if (prepared.appid !== appid) {
        await multiplayerClearRestore(prepared.session).catch((e) => logError("multiplayerClearRestore", e));
        return { ok: false, error: "launch_failed" };
    }
    if (!(await writeLaunchOptions(appid, prepared.options))) {
        await restore(record);
        return { ok: false, error: "shortcut_unset" };
    }
    if (prepared.steamInput !== undefined) {
        await writeSteamInput(appid, prepared.steamInput, "for the launch");
    }
    const steamGameId = appStore.GetAppOverviewByAppID(appid)?.gameid;
    if (!steamGameId) {
        await restore(record);
        return { ok: false, error: "shortcut_gone" };
    }
    await showTitleWithLayout(record, prepared.inputProfile === true);
    played = record;
    playedRunning = false;
    publishRunning({ playedGameId: gameId });
    window.clearTimeout(playStartTimer);
    whenGivenUp(appid, () => played === record && !playedRunning, (timer) => { playStartTimer = timer; },
        () => void restore(record));
    SteamClient.Apps.RunGame(steamGameId, "", -1, LAUNCH_SOURCE);
    return { ok: true };
}

export async function startMultiplayerRound(): Promise<MultiplayerLaunchResult> {
    const started = await multiplayerStart(screenSize());
    if (!started.ok || !started.appid) {
        return { ok: false, error: started.error ?? "launch_failed" };
    }
    playStart();
    await new Promise((resolve) => window.setTimeout(resolve, START_SOUND_MS));
    let result: MultiplayerLaunchResult;
    try {
        result = await launchMultiplayer(started.appid, multiplayerChoices().hardcore);
    }
    catch (e) {
        logError("multiplayer: the host's launch", e);
        result = { ok: false, error: "launch_failed" };
    }
    if (!result.ok) {
        multiplayerStartCancel(result.error ?? "launch_failed").catch((e) => logError("multiplayerStartCancel", e));
    }
    return { ...result, round: started.round };
}

function toast(line: string) {
    const language = getCurrentLanguage();
    toaster.toast({ title: t(language, "Play Together"), body: t(language, line) });
}

function playFanfare(key: string) {
    if (fanfareFor === key) {
        return;
    }
    fanfareFor = key;
    fanfareEndsAt = Date.now() + START_SOUND_MS;
    playStart();
}

async function autoStart(key: string, appid: number, steps: string, game: string) {
    if (startedFor === key) {
        return;
    }
    startedFor = key;
    playFanfare(key);
    const wait = fanfareEndsAt - Date.now();
    if (wait > 0) {
        await new Promise((resolve) => window.setTimeout(resolve, wait));
    }
    if (steps === "rmg") {
        await showNetplaySteps(getCurrentLanguage(), game);
    }
    if (anyGameRunning()) {
        toast("Close your game first");
        await pressMultiplayerReady(false, "other_game");
        return;
    }
    const result = await launchMultiplayer(appid, multiplayerChoices().hardcore);
    if (!result.ok) {
        publishFailure(result.gate ?? result.error ?? "launch_failed");
        await pressMultiplayerReady(false, result.error === "gate" ? "launch_failed" : result.error ?? "launch_failed");
    }
}

async function rejoinRound(appid: number) {
    if (anyGameRunning()) {
        if (runningAppId() !== appid) {
            await pressMultiplayerReady(false, "other_game");
        }
        return;
    }
    toast("Connection lost, rejoining the round");
    const result = await launchMultiplayer(appid, multiplayerChoices().hardcore);
    if (!result.ok) {
        logMultiplayer(`the rejoin didn't launch (${result.gate ?? result.error ?? "launch_failed"})`);
    }
}

function followCurrentGame() {
    window.clearTimeout(followTimer);
    const since = Date.now();
    followTimer = window.setTimeout(async () => {
        if (!registered || isNonRaGame(roundGameId) || currentGameMovedSince(since)) {
            return;
        }
        try {
            const checked = await checkCurrentGame();
            noteUpdatedSets(checked?.updatedSets);
            noteSetsLearned(checked);
            if (checked?.changed) {
                const refreshed = await refreshCurrentGame(true, false);
                noteSetsLearned(refreshed);
                noteUpdatedSets(refreshed.needsSettings ? undefined : refreshed.staleSets);
                noteCurrentGameRefreshed(refreshed);
            }
        }
        catch (e) {
            logError("multiplayer: following the launched game", e);
        }
    }, FOLLOW_AFTER_MS);
}

function endPlayed() {
    playBackupAppid = 0;
    saveBackupsPlayEnded().catch((e) => logError("play: the save backup after the game", e));
}

function stopPlayFollow() {
    if (playFollow) {
        window.clearTimeout(playFollow.timer);
        playFollow = null;
    }
}

function followPlayedGame(follow: PlayFollow) {
    const since = Date.now();
    const until = since + PLAY_FOLLOW_FOR_MS;
    const check = async () => {
        if (playFollow !== follow || !registered || currentGameMovedSince(since)) {
            return;
        }
        try {
            const checked = await checkCurrentGame();
            noteUpdatedSets(checked?.updatedSets);
            noteSetsLearned(checked);
            const moved = checked?.currentGameId != null && checked.currentGameId !== checked.cachedGameId;
            if (playFollow === follow && checked?.changed) {
                if (moved) {
                    playFollow = null;
                }
                const refreshed = await refreshCurrentGame(true, false);
                noteSetsLearned(refreshed);
                noteUpdatedSets(refreshed.needsSettings ? undefined : refreshed.staleSets);
                noteCurrentGameRefreshed(refreshed);
                if (moved) {
                    return;
                }
            }
        }
        catch (e) {
            logError("play: following the launched game", e);
        }
        if (playFollow === follow && Date.now() + PLAY_FOLLOW_EVERY_MS <= until) {
            follow.timer = window.setTimeout(() => void check(), PLAY_FOLLOW_EVERY_MS);
        }
    };
    follow.timer = window.setTimeout(() => void check(), FOLLOW_AFTER_MS);
}

function noteRunningApp(appid: number) {
    const name = appid ? appStore.GetAppOverviewByAppID(appid)?.display_name ?? "" : "";
    multiplayerRunningApp(name).catch((e) => logError("multiplayerRunningApp", e));
}

function noteStartedGame(appid: number, second = false) {
    window.setTimeout(async () => {
        if (!registered) {
            return;
        }
        let found = false;
        try {
            found = (await noteRunningGame(appid)).found;
        }
        catch (e) {
            logError("play: noting the running game", e);
        }
        if (!found && !second) {
            noteStartedGame(appid, true);
        }
    }, second ? FOLLOW_AFTER_MS - STARTED_LOOK_MS : STARTED_LOOK_MS);
}

function onCurrentGame(payload: Payload) {
    noteCurrentGameRefreshed({ payload, changed: true });
}

function onAppLifetime(event: SteamAppLifetimeEvent) {
    noteRunningApp(event?.bRunning ? event.unAppID : 0);
    if (event?.bRunning) {
        publishRunning({ appid: event.unAppID });
        noteStartedGame(event.unAppID);
    }
    else if (event?.unAppID === running.appid) {
        publishRunning({ appid: 0 });
    }
    const follow = playFollow;
    if (playBackupAppid && event?.unAppID === playBackupAppid && !event.bRunning) {
        endPlayed();
    }
    if (follow && event?.unAppID === follow.appid) {
        if (!event.bRunning) {
            stopPlayFollow();
        }
        else if (!follow.started) {
            follow.started = true;
            window.clearTimeout(follow.timer);
            if (follow.follows && !NO_ACHIEVEMENTS.includes(follow.kind)) {
                followPlayedGame(follow);
            }
        }
    }
    const mine = played;
    if (mine && event?.unAppID === mine.appid) {
        if (event.bRunning) {
            playedRunning = true;
        }
        else {
            void restore(mine);
        }
    }
    const record = launched;
    if (event?.bRunning && event.unAppID !== record?.appid) {
        const room = multiplayerRoomMarker();
        if (room.role === "guest" && room.ready) {
            void pressMultiplayerReady(false, "unreadied_other_game");
        }
    }
    if (!record || event?.unAppID !== record.appid) {
        return;
    }
    if (event.bRunning) {
        publish({ running: true });
        if (roundGameId) {
            publishRunning({ playedGameId: roundGameId });
        }
        return;
    }
    publish({ appid: 0, running: false });
    forgetRound();
    multiplayerLaunchEnded().catch((e) => logError("multiplayerLaunchEnded", e));
    void restore(record);
}

let padOrderTimer = 0;

function keepHostFirst() {
    if (padOrderTimer) {
        return;
    }
    padOrderTimer = window.setTimeout(async function look() {
        let answer: { swap: [number, number] | null; done: boolean; builtInLast?: boolean };
        try {
            answer = await streamPadSwap();
            if (answer.swap && answer.builtInLast) {
                const slots = (await readSteamPads())?.map((pad) => pad.slot);
                if (slots && !answer.swap.every((slot) => slots.includes(slot))) {
                    answer = { ...answer, swap: null };
                }
            }
        }
        catch (e) {
            logError("stream play: reading the controller order", e);
            padOrderTimer = 0;
            return;
        }
        if (answer.done || launched === null) {
            padOrderTimer = 0;
            return;
        }
        if (Array.isArray(answer.swap)) {
            SteamClient.Input.SwapControllerOrder(answer.swap[0], answer.swap[1]);
        }
        padOrderTimer = window.setTimeout(look, PAD_ORDER_MS);
    }, PAD_ORDER_MS);
}

function onSessionEvent(payload: {
    state?: string;
    error?: string;
    appid?: number;
    room?: string;
    round?: number;
    steps?: string;
    game?: string;
    emulator?: string;
    mode?: string;
    session?: string;
}) {
    if (payload?.state === "starting") {
        playFanfare(`${payload.room ?? ""}:${Number(payload.round) || 0}`);
        return;
    }
    if (payload?.state === "autostart") {
        if (payload.appid) {
            void autoStart(`${payload.room ?? ""}:${Number(payload.round) || 0}`, payload.appid, payload.steps ?? "", payload.game ?? "");
        }
        return;
    }
    if (payload?.state === "rejoin") {
        if (payload.appid) {
            void rejoinRound(payload.appid);
        }
        return;
    }
    if (payload?.state === "playing") {
        if (!((payload.emulator === "dolphin" || payload.emulator === "rmg") && payload.mode === "couch")) {
            followCurrentGame();
        }
        if (payload.mode === "stream") {
            keepHostFirst();
        }
        return;
    }
    if (payload?.state === "sunshine_down") {
        const language = getCurrentLanguage();
        showMultiplayerProblem(language, "Sunshine Didn't Restart", t(language,
            "Sunshine failed to restart for some reason. Try restarting your device. If this does not work, press Remove Stream Tools in the room's Stream Options tab, then Set Up Streaming to reinstall it."));
        return;
    }
    if (payload?.state === "ended") {
        const record = launched;
        if (record && record.session === payload.session && runningAppId() !== record.appid) {
            publish({ appid: 0, running: false });
            forgetRound();
            void restore(record);
        }
        return;
    }
    if (payload?.state !== "failed") {
        return;
    }
    publishFailure(payload.error ?? "launch_failed");
    const record = launched;
    if (record) {
        void restore(record);
    }
}

async function restoreLeftover() {
    try {
        const { record } = await multiplayerRestoreRecord();
        if (!record || (playStarting() && record.session === played?.session)
            || (roundStarting() && record.session === launched?.session)) {
            return;
        }
        if (runningAppId() === record.appid) {
            if (record.play) {
                played = record;
                playedRunning = true;
                publishRunning({ playedGameId: record.gameId ?? 0 });
                return;
            }
            launched = record;
            publish({ appid: record.appid, running: true });
            return;
        }
        await restore(record);
    }
    catch (e) {
        logError("multiplayer: restoring leftover launch options", e);
    }
}

export function registerMultiplayerSession() {
    try {
        lifetimeHandle = SteamClient.GameSessions.RegisterForAppLifetimeNotifications(onAppLifetime);
    }
    catch (e) {
        logError("multiplayer: couldn't register for app lifetime notifications", e);
    }
    addEventListener(SESSION_EVENT, onSessionEvent);
    addEventListener(CURRENT_GAME_EVENT, onCurrentGame);
    registered = true;
    noteRunningApp(runningAppId());
    publishRunning({ appid: runningAppId() });
    stopRoomWatch = subscribeMultiplayerRoom(() => {
        const room = multiplayerRoomMarker();
        if (room.role !== "guest") {
            startedFor = "";
        }
        const pending = room.autostart;
        if (pending) {
            void autoStart(`${pending.room}:${pending.round}`, pending.appid, pending.steps ?? "", pending.game ?? "");
        }
    });
    void restoreLeftover();
}

export function unregisterMultiplayerSession() {
    registered = false;
    stopRoomWatch?.();
    stopRoomWatch = null;
    window.clearTimeout(followTimer);
    window.clearTimeout(playStartTimer);
    stopPlayFollow();
    stopBuiltInLast();
    lifetimeHandle?.unregister();
    lifetimeHandle = null;
    removeEventListener(SESSION_EVENT, onSessionEvent);
    removeEventListener(CURRENT_GAME_EVENT, onCurrentGame);
}

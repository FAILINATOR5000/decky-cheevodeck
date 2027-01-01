import { toaster } from "@decky/api";
import { Navigation, QuickAccessTab } from "@decky/ui";

import { closeRunningGame, multiplayerPlayInfo, multiplayerSavePlayPick, multiplayerSetVersion, runningGameClosable } from "../api";
import { askEmulatorQuestion } from "../components/emulators/EmulatorQuestionModal";
import { showCantClose } from "../components/game/CantCloseModal";
import { askVersion } from "../components/game/VersionChooserModal";
import { showMultiplayerProblem } from "../components/multiplayer/ProblemModal";
import { t, type LanguageCode } from "../locales";
import type { PlayChoice, PlayInfo, PlayPick } from "../types";
import { logError } from "./errors";
import { noteGameFilesChanged } from "./gameFilePick";
import { oweQuickAccessReturn } from "./modalRegistry";
import { problemText } from "./multiplayerProblems";
import { logMultiplayer } from "./multiplayerRoomState";
import { anyGameRunning, launchInFlight, playGame } from "./multiplayerSession";
import { focusOurPlugin, quickAccessIsHidden } from "./quickAccess";
import { savesReady } from "./saveFolder";
import { runningAppId } from "./steam/runningApp";

const EXIT_WAIT_MS = 10000;
const REOPEN_STEP_MS = 100;

export function anotherGameRunning(language: LanguageCode) {
    showMultiplayerProblem(language, "Another Game Is Running", t(language, "Another game is running. Please close it first."));
}

let closing = false;

export async function stopRunningGame(language: LanguageCode, appid: number) {
    if (closing) {
        return;
    }
    closing = true;
    try {
        const closable = await runningGameClosable(appid);
        if (closable.error === "unsupported") {
            showCantClose(language);
            return;
        }
        if (!closable.ok) {
            return;
        }
        const yes = await askEmulatorQuestion({
            language,
            title: t(language, "Close Game"),
            text: t(language, "This game is currently running. Would you like to safely shut it down? Ensure everything is saved first!"),
            confirm: t(language, "Yes"),
            cancel: t(language, "No"),
            focusCancel: true,
            shutOnYes: true
        });
        if (!yes) {
            return;
        }
        const result = await closeRunningGame(appid);
        if (result.ok) {
            reopenAfterExit(appid);
        }
        else {
            if (result.error === "still_running") {
                toaster.toast({ title: t(language, "Close Game"), body: t(language, "The game didn't close. Use your hotkeys to close it.") });
            }
            openQuickAccess();
        }
    }
    catch (e) {
        logError("play: closing the running game", e);
        openQuickAccess();
    }
    finally {
        closing = false;
    }
}

function openQuickAccess() {
    try {
        focusOurPlugin();
        Navigation.OpenQuickAccessMenu(QuickAccessTab.Decky);
    }
    catch (e) {
        logError("play: couldn't open the QAM again after Stop", e);
    }
}

function reopenAfterExit(appid: number) {
    const began = Date.now();
    const timer = window.setInterval(() => {
        if (runningAppId() !== appid) {
            window.clearInterval(timer);
            if (quickAccessIsHidden()) {
                logMultiplayer(`stop: QAM reopened, app ended at +${Date.now() - began} ms`);
                openQuickAccess();
            }
        }
        else if (Date.now() - began > EXIT_WAIT_MS) {
            window.clearInterval(timer);
            logMultiplayer(`stop: Steam still runs app ${appid} after ${EXIT_WAIT_MS} ms, QAM left shut`);
        }
    }, REOPEN_STEP_MS);
}

function launchGame(language: LanguageCode, gameId: number, appid: number, fallback: boolean, choice: PlayChoice = null, kind = "",
    baseId: number | null = null) {
    if (anyGameRunning() || launchInFlight()) {
        anotherGameRunning(language);
        return;
    }
    playGame(gameId, appid, fallback, choice, kind, baseId)
        .then((result) => {
            if (result.error === "busy") {
                anotherGameRunning(language);
            }
            else if (!result.ok) {
                showMultiplayerProblem(language, "Couldn't Start",
                    problemText(language, result.gate ?? result.error ?? "launch_failed", result.detail));
            }
        })
        .catch((e) => logError("play: the launch threw", e));
}

function versionAsked(info: PlayInfo | null): boolean {
    return !!info?.versions && info.versions.count >= 2 && info.versions.how !== "chosen";
}

export async function chooseVersion(language: LanguageCode, gameId: number, info: PlayInfo | null,
    returnAfterPick = false): Promise<string | null | undefined> {
    const versions = info?.versions;
    if (!versions || versions.count < 2) {
        return undefined;
    }
    if (versions.how === "chosen") {
        return versions.active;
    }
    const hash = await askVersion(language, gameId, versions, returnAfterPick);
    if (hash === null) {
        return null;
    }
    try {
        const saved = await multiplayerSetVersion(gameId, hash);
        if (!saved.ok) {
            logError("versions: the chosen version wasn't saved", new Error(hash));
        }
    }
    catch (e) {
        logError("versions: couldn't save the chosen version", e);
    }
    noteGameFilesChanged();
    return hash;
}

async function folderSettled(language: LanguageCode, gameId: number, info: PlayInfo, choice: PlayChoice): Promise<boolean> {
    if (info.kind !== "xemu" || anyGameRunning() || launchInFlight()) {
        return true;
    }
    return savesReady(language, gameId, choice);
}

function pickChoice(pick: PlayPick | null | "saved", version = "", disc = ""): PlayChoice {
    if (!version) {
        return pick === "saved" ? null : pick ?? {};
    }
    if (pick === "saved") {
        return disc ? { version, disc } : { version };
    }
    return { ...(pick ?? { appid: 0, kind: "", core: "" }), version, ...(disc ? { disc } : {}) };
}

export async function playChosen(language: LanguageCode, gameId: number, info: PlayInfo, before?: () => void) {
    const chose = versionAsked(info);
    const version = await chooseVersion(language, gameId, info);
    if (version === null) {
        return;
    }
    if (version === undefined) {
        if (!(await folderSettled(language, gameId, info, null))) {
            return;
        }
        before?.();
        launchGame(language, gameId, info.appid, info.fallback, null, info.kind ?? "", info.coreGameId ?? null);
        return;
    }
    const choice = { version };
    try {
        const picked = info.versions?.how === "chosen" && info.versions.active === version
            ? info
            : await multiplayerPlayInfo(gameId, choice, "", info.coreGameId ?? null);
        if (!picked.launchable) {
            if (chose) {
                oweQuickAccessReturn();
            }
            showMultiplayerProblem(language, "Couldn't Start", problemText(language, picked.gate ?? "launch_failed", picked.detail));
            return;
        }
        if (!(await folderSettled(language, gameId, picked, choice))) {
            return;
        }
        before?.();
        launchGame(language, gameId, picked.appid, picked.fallback, choice, picked.kind ?? "", picked.coreGameId ?? null);
    }
    catch (e) {
        logError("play: couldn't start the chosen version", e);
    }
}

export async function launchPick(language: LanguageCode, gameId: number, pick: PlayPick | null | "saved", remember: boolean,
    version = "", disc = "", baseId: number | null = null) {
    try {
        if (remember && pick !== "saved") {
            await multiplayerSavePlayPick(gameId, "play", pick);
        }
        const choice = pickChoice(pick, version, disc);
        const picked = await multiplayerPlayInfo(gameId, choice, "", baseId);
        if (!picked.launchable) {
            showMultiplayerProblem(language, "Couldn't Start", problemText(language, picked.gate ?? "launch_failed", picked.detail));
            return;
        }
        if (!(await folderSettled(language, gameId, picked, choice))) {
            return;
        }
        launchGame(language, gameId, picked.appid, picked.fallback, choice, picked.kind ?? "", picked.coreGameId ?? null);
    }
    catch (e) {
        logError("play: Play With couldn't start the pick", e);
    }
}

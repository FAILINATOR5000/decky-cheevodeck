import { toaster } from "@decky/api";
import { Navigation, QuickAccessTab } from "@decky/ui";

import { closeRunningGame, multiplayerPlayInfo, multiplayerSavePlayPick, runningGameClosable } from "../api";
import { askEmulatorQuestion } from "../components/emulators/EmulatorQuestionModal";
import { showCantClose } from "../components/game/CantCloseModal";
import { showMultiplayerProblem } from "../components/multiplayer/ProblemModal";
import { t, type LanguageCode } from "../locales";
import type { PlayPick } from "../types";
import { logError } from "./errors";
import { problemText } from "./multiplayerProblems";
import { logMultiplayer } from "./multiplayerRoomState";
import { anyGameRunning, launchInFlight, playGame, type PlayChoice } from "./multiplayerSession";
import { focusOurPlugin, quickAccessIsHidden } from "./quickAccess";
import { runningAppId } from "./steam/runningApp";

const EXIT_WAIT_MS = 10000;
const REOPEN_STEP_MS = 100;

export function anotherGameRunning(language: LanguageCode) {
    showMultiplayerProblem(language, "Another Game Is Running", t(language, "Close the running game first"));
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

export function launchGame(language: LanguageCode, gameId: number, appid: number, fallback: boolean, choice: PlayChoice = null, kind = "") {
    if (anyGameRunning() || launchInFlight()) {
        anotherGameRunning(language);
        return;
    }
    playGame(gameId, appid, fallback, choice, kind)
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

export async function launchPick(language: LanguageCode, gameId: number, pick: PlayPick | null, remember: boolean) {
    try {
        if (remember) {
            await multiplayerSavePlayPick(gameId, "play", pick);
        }
        const choice = pick ?? {};
        const picked = await multiplayerPlayInfo(gameId, choice);
        if (!picked.launchable) {
            showMultiplayerProblem(language, "Couldn't Start", problemText(language, picked.gate ?? "launch_failed", picked.detail));
            return;
        }
        launchGame(language, gameId, picked.appid, picked.fallback, choice, picked.kind ?? "");
    }
    catch (e) {
        logError("play: Play With couldn't start the pick", e);
    }
}

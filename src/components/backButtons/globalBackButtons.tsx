import { addEventListener, removeEventListener } from "@decky/api";
import {
    getCachedPayload,
    getNotifications,
    getSettings,
    loadGameGuides,
    logFocusDebug,
    markNotificationsSeen,
    prefetchGameIcons,
    saveBatterySaver,
    saveDoNotDisturb,
    saveSavedCommentsPrefs
} from "../../api";
import { ensureLanguageLoaded, getCurrentLanguage, t } from "../../locales";
import type { LanguageCode } from "../../locales";
import type { GameGuidesRecord, ShortcutAction } from "../../types";
import { GLOBAL_SHORTCUT_ACTIONS } from "../../utils/options";
import { logError } from "../../utils/errors";
import { lastOpenedGuide } from "../../utils/guidesResolve";
import { cheevoModalCount, cheevoModalOpen, forgetQuickAccessRequest, showManagedModal } from "../../utils/modalRegistry";
import type { PanelEntry } from "../../utils/pendingPanelEntry";
import { captureSnapshot } from "../../utils/snapshot";
import { holdPushToTalk, pressVoiceMute } from "../../utils/voiceChat";
import { startupSettingsSettled } from "../../utils/frontendSettings";
import { showToggleToast } from "../../utils/toggleToast";
import { playToggleSound, PRESS_TOAST_DELAY_MS } from "../../utils/navSound";
import { toggleScreenDarken } from "../darken/screenDarken";
import { openPanelOn, quickAccessIsHidden } from "../../utils/quickAccess";
import { browserJustOpened, browserModalOpen, minimizeBrowserModal, openBrowserModal } from "../browser/BrowserModal";
import { openCalculatorModal } from "../calculator/CalculatorModal";
import { GuidesReaderModal } from "../guides/GuidesReaderModal";
import { GameSearchModal } from "../pickers/GameSearchModal";
import { openLastMemory } from "../memories/openLastMemory";
import { ourPanelIsShowing } from "../panel/PanelShownGate";
import { learnNoticesDue, openNoticesFirst } from "../multiplayer/ImportantNoticeModal";
import { NotificationsModal } from "../notifications/NotificationsModal";
import { buildStandaloneNotificationNav } from "../notifications/standaloneNotificationNav";
import { recordMilestoneEvent } from "../../utils/milestoneEvents";
import { rememberMultiplayerPage } from "../../utils/multiplayerChoices";

const BACK_BUTTON_EVENT = "cheevodeck_back_button";

type PageAction =
    | "dolphinMapper"
    | "stormbreaker"
    | "socialActivity"
    | "socialhub"
    | "news"
    | "aotw"
    | "events"
    | "newsets"
    | "subscribeddiscussions"
    | "savedcomments"
    | "trackedsets"
    | "milestones"
    | "profile";

type SummonAction =
    | "browser"
    | "calculator"
    | "currentGuide"
    | "memories"
    | "lastMemory"
    | "snapshot"
    | "doNotDisturb"
    | "batterySaver"
    | "notifications"
    | "playTogether"
    | "search"
    | PageAction;

let summoning = false;

let registered = false;

function mayOpen(action: string): boolean {
    if (!quickAccessIsHidden()) {
        logFocusDebug("backButtons:drop", action, "qam visible");
        return false;
    }
    if (cheevoModalOpen()) {
        logFocusDebug("backButtons:drop", action, "modal open");
        return false;
    }
    return true;
}

async function summonCurrentGuide(language: LanguageCode) {
    if (summoning) {
        return;
    }
    summoning = true;
    try {
        const { payload } = await getCachedPayload();
        const gameId = payload?.gameId ?? null;
        if (gameId == null) {
            logFocusDebug("backButtons:drop", "currentGuide", "no cached game");
            return;
        }

        let record: GameGuidesRecord;
        try {
            record = await loadGameGuides(gameId);
        } catch (e) {
            logError("backButtons: couldn't read guides for the current game", e);
            return;
        }
        const settings = await getSettings();

        if (!mayOpen("currentGuide")) {
            return;
        }

        const last = lastOpenedGuide(record);
        if (last === null) {
            openPanelOn({ kind: "guides" });
            return;
        }

        const { faqId, guide, gameUrl } = last;
        recordMilestoneEvent("global_last_guide");
        const showIcons = settings?.showIcons ?? true;
        if (showIcons) {
            void prefetchGameIcons([{ gameId, imageIcon: payload?.imageIcon ?? null }]);
        }
        showManagedModal((close) => (
            <GuidesReaderModal
                language={language}
                title={guide.title || payload?.title || t(language, "Guide")}
                gameId={gameId}
                imageIcon={payload?.imageIcon ?? null}
                showIcons={showIcons}
                faqId={faqId}
                gameUrl={gameUrl}
                initialContent={null}
                initialSection={guide.lastAnchor || null}
                mouseKeyboardMode={settings?.mouseKeyboardMode ?? false}
                close={close}
            />
        ));
    } catch (e) {
        logError("backButtons: couldn't summon the current guide", e);
    } finally {
        summoning = false;
    }
}

async function toggleSetting(action: "doNotDisturb" | "batterySaver", language: LanguageCode) {
    if (summoning) {
        return;
    }
    summoning = true;
    try {
        const settings = await getSettings();
        if (!mayOpen(action)) {
            return;
        }
        if (action === "doNotDisturb") {
            playToggleSound(!settings.doNotDisturb);
            const result = await saveDoNotDisturb(!settings.doNotDisturb);
            showToggleToast(language, "Do Not Disturb", result.doNotDisturb, PRESS_TOAST_DELAY_MS);
        } else {
            playToggleSound(!settings.batterySaver);
            const result = await saveBatterySaver(!settings.batterySaver);
            showToggleToast(language, "Standby", result.batterySaver, PRESS_TOAST_DELAY_MS);
        }
    } catch (e) {
        logError(`backButtons: couldn't toggle ${action}`, e);
    } finally {
        summoning = false;
    }
}

async function summonNotifications(language: LanguageCode) {
    if (summoning) {
        return;
    }
    summoning = true;
    try {
        const [payload, settings] = await Promise.all([getNotifications(), getSettings()]);
        if (!mayOpen("notifications")) {
            return;
        }
        recordMilestoneEvent("shortcut_notifications");
        const nav = buildStandaloneNotificationNav(language, settings);
        showManagedModal(
            (close) => (
                <NotificationsModal
                    initialNotifications={payload?.notifications ?? []}
                    seenAtSnapshot={payload?.lastSeenAt ?? 0}
                    language={language}
                    showIcons={settings.showIcons}
                    showPlayTogether={settings.showPlayTogether}
                    nav={nav}
                    close={close}
                />
            ),
            { needsMarkSeen: true, onClose: () => { void markNotificationsSeen(); } }
        );
    } catch (e) {
        logError("backButtons: couldn't open notifications", e);
    } finally {
        summoning = false;
    }
}

async function pageEntry(action: PageAction): Promise<PanelEntry | null> {
    switch (action) {
        case "dolphinMapper":
            return { kind: "dolphinMapper" };
        case "stormbreaker":
            return { kind: "stormbreaker" };
        case "trackedsets":
            return { kind: "trackedSets" };
        case "milestones":
            return { kind: "milestones", tab: "milestones" };
        case "socialActivity":
            return { kind: "socialTab", tab: "activity" };
        case "news":
            return { kind: "socialTab", tab: "newsEvents", newsSub: "news" };
        case "aotw":
            return { kind: "aotw" };
        case "events":
            return { kind: "socialTab", tab: "newsEvents", newsSub: "events" };
        case "newsets":
            return { kind: "socialTab", tab: "newsEvents", newsSub: "newSets" };
        case "subscribeddiscussions":
        case "savedcomments": {
            await saveSavedCommentsPrefs({ subTab: action === "savedcomments" ? "savedComments" : "subscribed" });
            return { kind: "socialTab", tab: "subscribedDiscussions" };
        }
        case "socialhub": {
            const settings = await getSettings();
            return {
                kind: "socialTab",
                tab: settings.socialEntryDefault === "lastUsed" ? null : settings.socialEntryDefault
            };
        }
        case "profile": {
            const settings = await getSettings();
            const username = String(settings.username || "").trim();
            if (!username) {
                return null;
            }
            return { kind: "profile", username, ulid: settings.activeUlid || null };
        }
    }
}

async function openPlayTogether(language: LanguageCode) {
    rememberMultiplayerPage("play");
    await learnNoticesDue();
    if (!mayOpen("playTogether")) {
        return;
    }
    const go = () => openPanelOn({ kind: "multiplayer" });
    const later = () => window.setTimeout(() => {
        if (quickAccessIsHidden()) {
            go();
        }
    }, 0);
    if (!openNoticesFirst(language, later)) {
        go();
    }
}

async function openGameSearch(language: LanguageCode) {
    if (summoning) {
        return;
    }
    summoning = true;
    let showIcons = true;
    let showPlayButton = true;
    let showHost = true;
    try {
        const settings = await getSettings();
        showIcons = settings.showIcons;
        showPlayButton = settings.showPlayButtonSearchGames;
        showHost = settings.showPlayTogether;
    } catch (e) {
        logError("backButtons: couldn't read settings for Search Game", e);
    } finally {
        summoning = false;
    }
    if (!mayOpen("search")) {
        return;
    }
    showManagedModal((close) => (
        <GameSearchModal
            language={language}
            showIcons={showIcons}
            outsidePanel
            showPlayButton={showPlayButton}
            showHost={showHost}
            onPick={(game) => {
                recordMilestoneEvent("search_game_info");
                close();
                window.setTimeout(() => {
                    if (quickAccessIsHidden()) {
                        openPanelOn({ kind: "game", gameId: game.gameId, viewedUsername: null, viewedUserRef: null });
                    }
                }, 0);
            }}
            close={close}
        />
    ));
}

async function landOn(action: PageAction) {
    if (summoning) {
        return;
    }
    summoning = true;
    try {
        const entry = await pageEntry(action);
        if (entry === null || !mayOpen(action)) {
            return;
        }
        openPanelOn(entry);
    } catch (e) {
        logError(`backButtons: couldn't open the panel for ${action}`, e);
    } finally {
        summoning = false;
    }
}

type BackButtonPayload = { action?: string | null; browserSnapshot?: boolean; combo?: boolean; down?: boolean; taken?: boolean };

function recordCombo(payload: BackButtonPayload) {
    if (payload.combo) {
        recordMilestoneEvent("menu_combo");
    }
}

async function onBackButton(payload: BackButtonPayload) {
    if (payload?.taken && payload.down !== false && !ourPanelIsShowing()) {
        logFocusDebug("backButtons:drop", payload.action ?? "snapshot", "left to DeckFlix");
        return;
    }
    if (payload?.browserSnapshot && browserModalOpen()) {
        const language = getCurrentLanguage();
        await ensureLanguageLoaded(language);
        void captureSnapshot(language);
        return;
    }
    const action = payload?.action;
    if (action === "pushToTalk") {
        holdPushToTalk(payload.down === true);
        return;
    }
    if (action === "voiceMute") {
        void pressVoiceMute();
        return;
    }
    if (typeof action !== "string" || !GLOBAL_SHORTCUT_ACTIONS.includes(action as ShortcutAction)) {
        return;
    }
    if (action === "browser" && browserJustOpened()) {
        logFocusDebug("backButtons:drop", action, "the panel just opened it");
        return;
    }
    if (action === "browser" && browserModalOpen() && quickAccessIsHidden() && cheevoModalCount() === 1) {
        logFocusDebug("backButtons", action, minimizeBrowserModal() ? "minimized" : "nothing to minimize");
        recordCombo(payload);
        return;
    }
    if (action === "darkenScreen") {
        if (!quickAccessIsHidden()) {
            logFocusDebug("backButtons:drop", action, "qam visible");
            return;
        }
        const on = toggleScreenDarken();
        recordCombo(payload);
        const language = getCurrentLanguage();
        await ensureLanguageLoaded(language);
        showToggleToast(language, "Darken Screen", on, PRESS_TOAST_DELAY_MS);
        return;
    }
    if (!mayOpen(action)) {
        return;
    }

    await startupSettingsSettled();
    const language = getCurrentLanguage();
    await ensureLanguageLoaded(language);
    if (!registered || !mayOpen(action)) {
        return;
    }
    forgetQuickAccessRequest();
    recordCombo(payload);

    const summon = action as SummonAction;
    switch (summon) {
        case "browser":
            recordMilestoneEvent("global_browser");
            openBrowserModal(language);
            break;
        case "calculator":
            openCalculatorModal(language);
            break;
        case "currentGuide":
            void summonCurrentGuide(language);
            break;
        case "memories":
            recordMilestoneEvent("global_memories");
            openPanelOn({ kind: "memories" });
            break;
        case "lastMemory":
            void openLastMemory(language, () => quickAccessIsHidden() && !cheevoModalOpen()).then((opened) => {
                if (opened) {
                    recordMilestoneEvent("global_last_memory");
                }
            });
            break;
        case "snapshot":
            void captureSnapshot(language);
            break;
        case "doNotDisturb":
        case "batterySaver":
            void toggleSetting(summon, language);
            break;
        case "notifications":
            void summonNotifications(language);
            break;
        case "playTogether":
            void openPlayTogether(language);
            break;
        case "search":
            recordMilestoneEvent("shortcut_search");
            void openGameSearch(language);
            break;
        default:
            void landOn(summon);
            break;
    }
}

export function registerGlobalBackButtons(): void {
    registered = true;
    addEventListener(BACK_BUTTON_EVENT, onBackButton);
}

export function unregisterGlobalBackButtons(): void {
    registered = false;
    removeEventListener(BACK_BUTTON_EVENT, onBackButton);
}

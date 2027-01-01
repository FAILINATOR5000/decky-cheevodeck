import { DialogButton, Focusable, ModalRoot } from "@decky/ui";
import { useEffect, useMemo, useState } from "react";

import { saveBackupsClear, saveBackupsInfo, saveBackupsRestore, saveBackupsSetConsole, saveBackupsSetGame } from "../../api";
import { useSlidingWindow } from "../../hooks/useSlidingWindow";
import { t, type LanguageCode } from "../../locales";
import type { SaveBackupReason, SaveBackupsInfo } from "../../types";
import { showToastAfter } from "../../utils/delayedToast";
import { logError } from "../../utils/errors";
import { formatDateTime } from "../../utils/fileWatcher";
import { showManagedModal } from "../../utils/modalRegistry";
import { PRESS_TOAST_DELAY_MS } from "../../utils/navSound";
import { modalSize } from "../../utils/scale";
import { SCROLL_WITH_STEAM_ANIMATION } from "../../utils/steam/scroll";
import { confirmAmber, modalBodyStyle, warnAmber } from "../../utils/style";
import { ButtonPrompt } from "../ui/ButtonPrompt";
import { ConfirmRow } from "../ui/ConfirmRow";
import { FocusableItem } from "../ui/FocusableItem";
import { HeadingStop } from "../ui/HeadingStop";
import { SlidingWindowRows } from "../ui/SlidingWindowRows";
import { SnapshotHotkey } from "../ui/SnapshotHotkey";
import { ToggleRow } from "../ui/ToggleRow";
import { RestoreDriveModal } from "./RestoreDriveModal";
import { SaveFolderRows } from "./SaveFolderRows";

const INTERVALS = [0, 5, 10, 15, 30, 60, 120];
const ROWS_INITIAL = 30;
const ROWS_STEP = 30;
const NAV_ENTER_MAINTAIN_Y = 3;
const RESTORE_POLL_MS = 3000;
const RESTORE_SLOW_MS = 500;

let restoringRow = "";

const REASON_LABELS: Record<SaveBackupReason, string> = {
    launch: "Before launch",
    couch: "Before Couch Play",
    link: "Before Link Play",
    stream: "Before Stream Play",
    end: "After session",
    mid: "Mid-session",
    "wii-copy-back": "Before Wii copy-back",
    restore: "Before restore",
    rtc: "Before real-time clock conversion",
    folder: "Before save folder",
    "folder-copy": "From the save folder"
};

export const RESTORE_ERRORS: Record<string, string> = {
    running: "Close the game first, then restore.",
    missing_folder: "This backup's save folder isn't there anymore, so it can't be restored.",
    missing_drive: "xemu's hard drive image isn't there anymore.",
    bad_drive: "CheevoDeck can't safely write to xemu's hard drive image. Nothing was changed.",
    no_space: "There isn't enough free space. Nothing was changed.",
    drive_full: "The Xbox's own drive is full. Delete a save in the game or in the Xbox dashboard first.",
    restoring: "Another save is being put back right now. Try again when it's done."
};

const CLOCK_NAMES: Record<string, string> = { gambatte: "Gambatte", sameboy: "SameBoy" };
const OTHER_CLOCK: Record<string, string> = { gambatte: "sameboy", sameboy: "gambatte" };

type Row =
    | { kind: "group"; key: string; label: string }
    | { kind: "backup"; key: string; id: string; at: number; reason: SaveBackupReason; clock: string; otherProfile: string };

const NO_ROWS: Row[] = [];
const NOBODY = "0".repeat(32);

function rowsOf(info: SaveBackupsInfo | null): Row[] {
    const groups = info?.groups ?? [];
    if (groups.length === 0) {
        return NO_ROWS;
    }
    const rows: Row[] = [];
    for (const group of groups) {
        const other = group.group.startsWith("eden-") && group.core !== NOBODY && info?.player && info.player !== group.core;
        if (groups.length > 1 || other) {
            rows.push({ kind: "group", key: `savebackups:group:${group.group}`, label: group.label });
        }
        for (const backup of group.backups) {
            const clock = backup.clock && backup.clock !== group.core && CLOCK_NAMES[backup.clock] ? backup.clock : "";
            rows.push({ kind: "backup", key: `savebackups:backup:${backup.id}`, id: backup.id, at: backup.at, reason: backup.reason,
                clock, otherProfile: other ? group.who : "" });
        }
    }
    return rows;
}

function OtherProfileModal(props: { language: LanguageCode; name: string; onYes: () => void; close: () => void }) {
    const { language, name, onYes, close } = props;
    return (
        <ModalRoot onCancel={close} onEscKeypress={close}>
            <SnapshotHotkey language={language} />
            <Focusable scrollIntoViewType={SCROLL_WITH_STEAM_ANIMATION}>
                <div style={{ fontSize: `${modalSize(20)}px`, fontWeight: 700, marginBottom: "12px" }}>
                    {t(language, "Different Profile")}
                </div>
                <div style={{ fontSize: `${modalSize(16)}px`, lineHeight: 1.4 }}>
                    {t(language, "You are attempting to restore a save from a different profile. Proceed?")}
                </div>
                <div style={{ ...modalBodyStyle(), marginTop: "8px" }}>
                    {t(language, "Only this profile's save is replaced: {{name}}", { name })}
                </div>
                <Focusable style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "16px" }} flow-children="row">
                    <div data-focus-key="savebackups:otherprofile:yes">
                        <DialogButton
                            onClick={() => {
                                close();
                                onYes();
                            }}
                        >
                            {t(language, "Yes")}
                        </DialogButton>
                    </div>
                    <div data-focus-key="savebackups:otherprofile:no">
                        <DialogButton onClick={close} autoFocus>{t(language, "No")}</DialogButton>
                    </div>
                </Focusable>
            </Focusable>
        </ModalRoot>
    );
}

export function SaveBackupsBody(props: {
    language: LanguageCode;
    gameId: number;
    initial?: SaveBackupsInfo;
    onLoaded?: (info: SaveBackupsInfo) => void;
}) {
    const { language, gameId } = props;
    const [info, setInfo] = useState<SaveBackupsInfo | null>(props.initial ?? null);
    const [armed, setArmed] = useState("");
    const [restoring, setRestoring] = useState(false);
    const [slowRow, setSlowRow] = useState(restoringRow);

    function load() {
        saveBackupsInfo(gameId)
            .then((next) => {
                if (next.ok) {
                    setInfo(next);
                }
            })
            .catch((e) => logError("save backups: couldn't list this game's backups", e));
    }

    useEffect(load, [gameId]);

    useEffect(() => {
        if (info) {
            props.onLoaded?.(info);
        }
    }, [info]);

    useEffect(() => {
        if (restoring || !info?.restoring) {
            return;
        }
        const timer = window.setTimeout(load, RESTORE_POLL_MS);
        return () => window.clearTimeout(timer);
    }, [info, restoring]);

    const rows = useMemo(() => rowsOf(info), [info]);
    const list = useSlidingWindow({
        items: rows,
        itemKey: (row) => row.key,
        focusKeyFor: (row) => row.key,
        windowId: "savebackups:list",
        heightScope: ["savebackups:list", language].join("|"),
        dynamicLoading: true,
        initialRows: ROWS_INITIAL,
        rowStep: ROWS_STEP,
        fullSteps: true,
        prefetchDistance: 4,
        sentinelRootMarginPx: 600,
        resetKey: String(gameId)
    });

    const consoleOff = info?.consoleOff === true;
    const gameOff = info?.off === true;
    const interval = info?.interval ?? 60;
    const running = info?.running === true;
    const busy = restoring || info?.restoring === true;
    const hasBackups = rows.length > 0;

    function toggleConsole(next: boolean) {
        if (!info?.systemId) {
            return;
        }
        saveBackupsSetConsole(info.systemId, next)
            .then((saved) => {
                if (saved.ok) {
                    setInfo((was) => was && { ...was, consoleOff: saved.consoleOff });
                }
            })
            .catch((e) => logError("save backups: couldn't save the console switch", e));
    }

    function saveGame(nextInterval: number | null, nextOff: boolean | null) {
        if (!info) {
            return;
        }
        saveBackupsSetGame(gameId, nextInterval, nextOff, null)
            .then((saved) => {
                if (saved.ok) {
                    setInfo((was) => was && { ...was, interval: saved.interval ?? was.interval, off: saved.off ?? was.off });
                }
            })
            .catch((e) => logError("save backups: couldn't save the game's backup settings", e));
    }

    function switchFolder(on: boolean) {
        saveBackupsSetGame(gameId, null, null, on)
            .then((saved) => {
                if (saved.ok) {
                    setInfo((was) => (was?.folder ? { ...was, folder: { ...was.folder, on: saved.folder === true } } : was));
                }
            })
            .catch((e) => logError("save folder: couldn't save the game's switch", e));
    }

    function cycleInterval() {
        saveGame(INTERVALS[(INTERVALS.indexOf(interval) + 1) % INTERVALS.length], null);
    }

    function pressBackup(id: string, otherProfile: string) {
        if (busy) {
            if (info?.drive && restoringRow !== `${gameId}:${id}`) {
                showToastAfter({ title: t(language, "Save Backups"), body: t(language, RESTORE_ERRORS.restoring) }, PRESS_TOAST_DELAY_MS);
            }
            return;
        }
        if (armed !== id) {
            setArmed(id);
            return;
        }
        setArmed("");
        if (otherProfile) {
            showManagedModal((close) => (
                <OtherProfileModal language={language} name={otherProfile} onYes={() => restore(id)} close={close} />
            ));
        }
        else if (info?.drive) {
            const { needed, free } = info.drive;
            showManagedModal((close) => (
                <RestoreDriveModal language={language} needed={needed} free={free} onYes={() => restore(id)} close={close} />
            ));
        }
        else {
            restore(id);
        }
    }

    function restore(id: string) {
        const key = `${gameId}:${id}`;
        restoringRow = key;
        setRestoring(true);
        setSlowRow("");
        const slow = window.setTimeout(() => setSlowRow(key), RESTORE_SLOW_MS);
        saveBackupsRestore(gameId, id)
            .then((result) => {
                const body = result.ok
                    ? t(language, "Save restored")
                    : t(language, RESTORE_ERRORS[result.error ?? ""] ?? "Couldn't restore this backup.");
                showToastAfter({ title: t(language, "Save Backups"), body }, PRESS_TOAST_DELAY_MS);
            })
            .catch((e) => logError("save backups: the restore threw", e))
            .finally(() => {
                window.clearTimeout(slow);
                restoringRow = "";
                setRestoring(false);
                load();
            });
    }

    function clearBackups() {
        saveBackupsClear(gameId)
            .catch((e) => logError("save backups: couldn't clear this game's backups", e))
            .finally(load);
    }

    const intervalLabel = interval === 0 ? t(language, "Off") : t(language, "{{count}} min", { count: interval });

    return (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px", minWidth: 0 }}>
            {info?.systemId ? (
                <ToggleRow
                    label={t(language, "Don't Back Up Saves for This Console")}
                    value={consoleOff}
                    onChange={toggleConsole}
                    controlled
                    bottomSeparator="none"
                    focusKey="savebackups:toggle:consoleOff"
                    help={t(language, "Stops backups for every {{console}} game. Backups already taken stay and can still be restored.",
                        { console: info.system || "" })}
                    modalHelp
                />
            ) : null}
            <ToggleRow
                label={t(language, "Don't Back Up Saves for This Game")}
                value={gameOff}
                onChange={(next) => saveGame(null, next)}
                disabled={!info || consoleOff}
                controlled
                bottomSeparator="none"
                focusKey="savebackups:toggle:off"
                help={consoleOff
                    ? t(language, "Turned off by Don't Back Up Saves for This Console.")
                    : t(language, "No backups before, during or after this game's sessions. Backups already taken stay and can still be restored.")}
                modalHelp
            />
            <FocusableItem
                focusKey="savebackups:interval"
                onClick={cycleInterval}
                disabled={!info || gameOff || consoleOff}
                bottomSeparator="none"
                help={t(language, "How often a copy is taken while the game runs, only when its save changed. Backups before and after every session are taken either way.")}
                modalHelp
            >
                <div style={{ width: "100%", display: "flex", alignItems: "center", gap: "12px" }}>
                    <span style={{ flex: 1, minWidth: 0, fontWeight: 700 }}>{t(language, "Mid-Session Backups")}</span>
                    <span style={{ flexShrink: 0 }}>{intervalLabel}</span>
                </div>
            </FocusableItem>
            {info?.folder && (
                <SaveFolderRows language={language} folder={info.folder} onSwitch={switchFolder} onChosen={load} />
            )}
            {info && !hasBackups && (
                <div style={modalBodyStyle()}>{t(language, "No backups yet")}</div>
            )}
            {hasBackups && (
                <>
                    <div style={{ fontSize: `${modalSize(16)}px`, fontWeight: 700, textAlign: "center", marginTop: "6px" }}>
                        {t(language, "Backups")}
                    </div>
                    <div style={modalBodyStyle()}>
                        <ButtonPrompt
                            language={language}
                            textKey={info?.undoable
                                ? "If you ever want to restore a backup, press {{button}} on it twice. You can always reverse the restore as well."
                                : "If you ever want to restore a backup, press {{button}} on it twice."}
                            button="a"
                            fontSize={modalSize(12)}
                            inline
                        />
                    </div>
                    {running && (
                        <div style={{ ...modalBodyStyle(), color: warnAmber, opacity: 1 }}>
                            {t(language, "Close the game to restore a backup.")}
                        </div>
                    )}
                </>
            )}
            <Focusable
                flow-children="column"
                resetNavOnEntry
                navEntryPreferPosition={NAV_ENTER_MAINTAIN_Y}
                style={{ display: hasBackups ? "flex" : "none", flexDirection: "column", gap: "6px" }}
            >
                <SlidingWindowRows list={list}>
                    {list.mountedItems.map((row, index) => {
                        const at = list.start + index;
                        if (row.kind === "group") {
                            return (
                                <HeadingStop
                                    key={row.key}
                                    focusKey={row.key}
                                    onGamepadFocus={() => list.onItemFocus(at)}
                                    onGamepadDirection={list.guardTopRow(at)}
                                    outerStyle={{ padding: "6px 0" }}
                                    style={{ ...modalBodyStyle(), fontWeight: 700, opacity: 1 }}
                                >
                                    {row.label}
                                </HeadingStop>
                            );
                        }
                        const isArmed = armed === row.id;
                        const isRestoring = busy && Boolean(info?.drive) && slowRow === `${gameId}:${row.id}`;
                        const reason = t(language, REASON_LABELS[row.reason]);
                        const clockName = CLOCK_NAMES[row.clock];
                        const clockLine = !row.clock ? undefined : row.reason === "rtc"
                            ? t(language, "CheevoDeck converted this game's clock from {{from}}'s format to {{to}}'s here. Restoring this puts back the {{from}} clock, and CheevoDeck converts it again the next time it launches the game.",
                                { from: clockName, to: CLOCK_NAMES[OTHER_CLOCK[row.clock]] })
                            : t(language, "This backup's game clock is in {{core}}'s format. Restoring it puts that clock back, and CheevoDeck converts it the next time it launches the game.",
                                { core: clockName });
                        return (
                            <FocusableItem
                                key={row.key}
                                focusKey={row.key}
                                outerStyle={{ width: "100%", minWidth: 0 }}
                                disabled={running}
                                onClick={() => pressBackup(row.id, row.otherProfile)}
                                onGamepadFocus={() => list.onItemFocus(at)}
                                onGamepadBlur={() => setArmed((was) => (was === row.id ? "" : was))}
                                onGamepadDirection={list.guardTopRow(at)}
                                bottomSeparator="none"
                                help={clockLine}
                                modalHelp
                            >
                                <div style={{ width: "100%", display: "flex", alignItems: "center", gap: "12px", textAlign: "left" }}>
                                    {isArmed ? (
                                        <span style={{ flex: 1, minWidth: 0, fontWeight: 700, color: confirmAmber }}>
                                            {t(language, "Press again to restore")}
                                        </span>
                                    ) : isRestoring ? (
                                        <span style={{
                                            flex: 1, minWidth: 0, fontSize: `${modalSize(15)}px`, color: warnAmber,
                                            whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis"
                                        }}>
                                            {t(language, "Restoring. Don't start xemu until it's done.")}
                                        </span>
                                    ) : (
                                        <>
                                            <span style={{ flex: 1, minWidth: 0, fontSize: `${modalSize(15)}px` }}>
                                                {formatDateTime(row.at, language)}
                                            </span>
                                            <span style={{ ...modalBodyStyle(), flexShrink: 0 }}>
                                                {clockName ? t(language, "{{reason}} ({{core}})", { reason, core: clockName }) : reason}
                                            </span>
                                        </>
                                    )}
                                </div>
                            </FocusableItem>
                        );
                    })}
                </SlidingWindowRows>
            </Focusable>
            <ConfirmRow
                focusKey="savebackups:clear"
                idleLabel={t(language, "Clear Backups")}
                armedLabel={t(language, "Press again to confirm")}
                onConfirm={clearBackups}
                disabled={!hasBackups}
                bottomSeparator="none"
                help={t(language, "Deletes every backup of this game's save. The save itself is left alone. Can't be undone.")}
                modalHelp
            />
        </div>
    );
}

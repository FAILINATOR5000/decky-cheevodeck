import { useEffect, useMemo, useRef, useState } from "react";

import { multiplayerInstallRows, type PlayInstallRow } from "../../api";
import { addEmulatorToSteam, installEmulatorAppimage, installEmulatorFlatpak } from "../../hooks/useEmulatorsController";
import { t, type LanguageCode } from "../../locales";
import { getCurrentControllerGlyphStyle } from "../../utils/controllerGlyphs";
import { useEmulatorJobs } from "../../utils/emulatorJobs";
import { logError } from "../../utils/errors";
import { modalEchoPending } from "../../utils/modalRegistry";
import { useMultiplayerRoomRole } from "../../utils/multiplayerRoomState";
import { modalBodyStyle, warnAmber } from "../../utils/style";
import { ButtonHints } from "../ui/ButtonHints";
import { CoreInstallLine, type CoreInstallState } from "./CoreInstall";

const POLL_MS = 500;
const POLL_TRIES = 20;
const RECHECK_MS = 1000;

const NO_INSTALLS: PlayInstallRow[] = [];

export type InstallRowState = { busy: boolean; addFailed: boolean; install?: CoreInstallState };

function idOf(row: PlayInstallRow): string {
    return `${row.kind}:${row.via}`;
}

function targetOf(row: PlayInstallRow): string {
    return `emulators:row:${row.kind}:${row.via}`;
}

const pause = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

export function useInstallRows(options: {
    language: LanguageCode;
    mode: "play" | "couch";
    gameId: number;
    ready: boolean;
    initial?: PlayInstallRow[];
    onLoaded?: (installs: PlayInstallRow[]) => void;
}) {
    const { language, mode, gameId, ready } = options;
    const guest = useMultiplayerRoomRole() === "guest";
    const [installs, setInstalls] = useState<PlayInstallRow[] | null>(options.initial ?? null);
    const [busy, setBusy] = useState<{ id: string; adding: boolean } | null>(null);
    const [addFailed, setAddFailed] = useState<string | null>(null);
    const [hidden, setHidden] = useState<string[]>([]);
    const [added, setAdded] = useState<number[]>([]);
    const [watched, setWatched] = useState<Record<string, string>>({});
    const [errors, setErrors] = useState<Record<string, string>>({});
    const adding = useRef(false);
    const asked = useRef(0);
    const recheck = useRef(0);
    const jobs = useEmulatorJobs();

    function load() {
        if (guest) {
            return;
        }
        asked.current += 1;
        const mine = asked.current;
        multiplayerInstallRows(mode, gameId)
            .then((found) => {
                if (found.ok && !adding.current && mine === asked.current) {
                    setInstalls(found.installs);
                }
            })
            .catch((e) => logError("play: listing what can be installed for this game", e));
    }

    useEffect(() => {
        if (ready) {
            load();
        }
    }, [ready]);

    useEffect(() => {
        if (installs !== null) {
            options.onLoaded?.(installs);
        }
    }, [installs]);

    useEffect(() => () => window.clearTimeout(recheck.current), []);

    const rows = useMemo(() => (installs === null || guest ? NO_INSTALLS
        : installs.filter((row) => !hidden.includes(idOf(row)))), [installs, guest, hidden]);

    useEffect(() => {
        const found: Record<string, string> = {};
        for (const row of rows) {
            const job = jobs.active.find((state) => state.target === targetOf(row));
            if (job && watched[targetOf(row)] !== job.job) {
                found[targetOf(row)] = job.job;
            }
        }
        if (Object.keys(found).length > 0) {
            setWatched((was) => ({ ...was, ...found }));
            setErrors((was) => Object.fromEntries(Object.entries(was).filter(([target]) => !(target in found))));
        }
    }, [jobs.active, rows]);

    useEffect(() => {
        const ended = jobs.state;
        if (ended === null || !(ended.target in watched) || watched[ended.target] !== ended.job) {
            return;
        }
        if (ended.stage === "failed") {
            setErrors((was) => ({ ...was, [ended.target]: ended.error }));
        }
        load();
        window.clearTimeout(recheck.current);
        recheck.current = window.setTimeout(load, RECHECK_MS);
    }, [jobs.finished]);

    function stateOf(row: PlayInstallRow): InstallRowState {
        const mine = busy !== null && busy.id === idOf(row);
        if (row.state === "add") {
            return { busy: mine, addFailed: addFailed === idOf(row) };
        }
        const job = jobs.active.find((state) => state.target === targetOf(row));
        const error = errors[targetOf(row)];
        let install: CoreInstallState | undefined;
        if (job) {
            install = { running: true, progress: job.progress, failed: false, error: "" };
        }
        else if (mine) {
            install = { running: true, progress: -1, failed: false, error: "" };
        }
        else if (error !== undefined) {
            install = { running: false, progress: -1, failed: true, error };
        }
        return { busy: mine, addFailed: false, install };
    }

    async function shortcutLanded(row: PlayInstallRow): Promise<boolean> {
        for (let tries = 0; tries < POLL_TRIES; tries += 1) {
            try {
                const found = await multiplayerInstallRows(mode, gameId);
                if (found.ok && !found.installs.some((entry) => idOf(entry) === idOf(row))) {
                    return true;
                }
            }
            catch (e) {
                logError("play: waiting for Steam to write a new shortcut", e);
            }
            await pause(POLL_MS);
        }
        return false;
    }

    async function install(row: PlayInstallRow) {
        const target = targetOf(row);
        if (jobs.active.some((state) => state.target === target)) {
            return;
        }
        setBusy({ id: idOf(row), adding: false });
        setErrors((was) => Object.fromEntries(Object.entries(was).filter(([key]) => key !== target)));
        const start = row.via === "flatpak" ? installEmulatorFlatpak : installEmulatorAppimage;
        try {
            await start(language, row.kind, row.name, target);
        }
        finally {
            setBusy(null);
        }
    }

    async function add(row: PlayInstallRow & { state: "add" }, afterAdd: (appid: number) => Promise<(() => void) | void>) {
        adding.current = true;
        setBusy({ id: idOf(row), adding: true });
        setAddFailed(null);
        try {
            const appid = await addEmulatorToSteam(language, row.kind, row.name, row.install, row.key);
            if (appid === null) {
                adding.current = false;
                setBusy(null);
                return;
            }
            if (appid === 0) {
                adding.current = false;
                setBusy(null);
                setAddFailed(idOf(row));
                return;
            }
            const landed = await shortcutLanded(row);
            const [apply, found] = await Promise.all([afterAdd(appid), multiplayerInstallRows(mode, gameId)]);
            adding.current = false;
            asked.current += 1;
            apply?.();
            if (!landed) {
                setHidden((was) => [...was, idOf(row)]);
                setAdded((was) => [...was, appid]);
            }
            setBusy(null);
            if (found.ok) {
                setInstalls(found.installs);
            }
            else {
                load();
            }
        }
        catch (e) {
            logError("play: adding an emulator to Steam from a picker", e);
            adding.current = false;
            setBusy(null);
            load();
        }
    }

    function press(row: PlayInstallRow, afterAdd: (appid: number) => Promise<(() => void) | void>) {
        if (busy !== null || modalEchoPending()) {
            return;
        }
        if (row.state === "add") {
            void add(row, afterAdd);
        }
        else {
            void install(row);
        }
    }

    return {
        rows,
        adding: busy !== null && busy.adding,
        stateOf,
        press,
        wasAdded: (appid: number) => added.includes(appid)
    };
}

type InstallRowLineProps = {
    language: LanguageCode;
    row: PlayInstallRow;
    state: InstallRowState;
    fontSize: number;
};

export function InstallRowLine(props: InstallRowLineProps) {
    const { language, row, state, fontSize } = props;
    if (row.state === "install") {
        return <CoreInstallLine language={language} state={state.install} fontSize={fontSize} emulator={row.name} />;
    }
    const style = { ...modalBodyStyle(), fontSize: `${fontSize}px` };
    return (
        <div style={{ display: "flex", flexDirection: "column", gap: "4px", marginTop: "4px" }}>
            <div style={style}>{t(language, state.busy ? "Adding to Steam…" : "Not in Steam yet")}</div>
            {state.addFailed && <div style={{ ...style, color: warnAmber, opacity: 1 }}>{t(language, "Couldn't add it to Steam.")}</div>}
            {!state.busy && (
                <ButtonHints style={getCurrentControllerGlyphStyle()} hints={[{ button: "a", label: t(language, "Add to Steam") }]} dense />
            )}
        </div>
    );
}

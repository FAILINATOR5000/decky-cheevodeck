import { DialogButton, Focusable, ModalRoot } from "@decky/ui";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import {
    multiplayerPickStartFolder,
    patchCopyDefaults,
    patchCreate,
    patchDestState,
    patchM3uPlan,
    patchMakeWritable,
    patchFetch,
    patchProbe,
    patchRelease,
    patchStop,
    type GameHashRow,
    type PatchBaseRow,
    type PatchJobState,
    type PatchOption,
    type PatchOutcome
} from "../../api";
import { useModalFloor } from "../../hooks/useModalFloor";
import { useSlidingWindow } from "../../hooks/useSlidingWindow";
import { t, type LanguageCode } from "../../locales";
import { logError } from "../../utils/errors";
import { noteGameFilesChanged } from "../../utils/gameFilePick";
import { showManagedModal } from "../../utils/modalRegistry";
import { forgetPatchFetch, patchFailureText, refreshPatchJobs, usePatchJobs } from "../../utils/patchJobs";
import { modalSize } from "../../utils/scale";
import { SCROLL_WITH_STEAM_ANIMATION } from "../../utils/steam/scroll";
import { achievementGreen, confirmAmber, errorRed, modalBodyStyle, warnAmber } from "../../utils/style";
import { DolphinInstallLine } from "../cheevocheck/DolphinInstallLine";
import { openPathPicker } from "../pickers/FilePickerModal";
import { FocusableItem } from "../ui/FocusableItem";
import { FocusTarget } from "../ui/FocusTarget";
import { HeadingStop } from "../ui/HeadingStop";
import { ProgressBar } from "../ui/ProgressBar";
import { SlidingWindowRows } from "../ui/SlidingWindowRows";
import { SnapshotHotkey } from "../ui/SnapshotHotkey";
import { ToggleRow } from "../ui/ToggleRow";

const HOME = "/home/deck";
const MIB = 1024 * 1024;
const ROWS_INITIAL = 30;
const ROWS_STEP = 30;
const NAV_ENTER_MAINTAIN_Y = 3;
const CHD_SYSTEMS = [9, 12, 21, 39, 40, 41, 43, 49, 56, 76];
const DOLPHIN_SYSTEMS = [16, 19];
const ZIP_SYSTEMS = [1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 13, 14, 15, 17, 25, 28, 44, 51, 69, 81];
const DOLPHIN_SOURCES = [".rvz", ".gcz", ".wia"];

const NOTES: Record<string, string> = {
    outside: "Not added to your library: it's outside the folder Cheevo Check scans.",
    no_scan: "Run Cheevo Check to add it to your library.",
    queued: "Cheevo Check is scanning; the copy is added when it finishes."
};

function shortPath(path: string): string {
    return path === HOME || path.startsWith(`${HOME}/`) ? `~${path.slice(HOME.length)}` : path;
}

function folderOf(path: string): string {
    return path.slice(0, path.lastIndexOf("/")) || "/";
}

type Folders = { file?: string; dest?: string; m3uUp?: boolean; makeM3u?: boolean; saveAs?: boolean };

const foldersByGame = new Map<number, Folders>();
let lastFolders: Folders = {};
const saveAsByFormat = new Map<string, boolean>();

function rememberFolders(gameId: number, seen: Folders) {
    foldersByGame.set(gameId, { ...foldersByGame.get(gameId), ...seen });
    lastFolders = { ...lastFolders, ...seen };
}

function nameOf(path: string): string {
    return path.slice(path.lastIndexOf("/") + 1);
}

function suffixOf(path: string): string {
    const name = nameOf(path);
    const dot = name.lastIndexOf(".");
    return dot > 0 ? name.slice(dot).toLowerCase() : "";
}

function megabytes(bytes: number): string {
    return (bytes / MIB).toFixed(1);
}

const ListFormat = (Intl as unknown as {
    ListFormat: new (locale: string, options: { type: "conjunction" }) => { format: (items: string[]) => string };
}).ListFormat;

function optionLabel(language: LanguageCode, option: PatchOption): string {
    if (!option.tracks || option.tracks.length < 2) {
        return option.name;
    }
    const list = new ListFormat(language, { type: "conjunction" }).format(option.tracks.map(String));
    return t(language, "{{name}} · Tracks {{list}}", { name: option.name, list });
}

function patchStepText(language: LanguageCode, step: string, pct: number | null,
    detail: { done?: number; total?: number; n?: number; m?: number }, source: string): string {
    if (step === "download") {
        return detail.total && detail.total > 0
            ? t(language, "Downloading patch… {{done}} of {{total}} MB", { done: megabytes(detail.done ?? 0), total: megabytes(detail.total) })
            : t(language, "Downloading patch…");
    }
    if (step === "unpack") {
        return detail.m
            ? t(language, "Reading the archive… {{n}} of {{m}} files", { n: detail.n ?? 0, m: detail.m })
            : t(language, "Unpacking…");
    }
    if (step === "extract") {
        if (source === ".chd") {
            return t(language, "Unpacking the disc from CHD… {{pct}}%", { pct: pct ?? 0 });
        }
        if (DOLPHIN_SOURCES.includes(source)) {
            return t(language, "Unpacking the disc from RVZ… {{pct}}%", { pct: pct ?? 0 });
        }
        return t(language, "Unpacking…");
    }
    if (step === "apply") {
        return detail.total
            ? t(language, "Making the patched copy… {{done}} of {{total}} MB", { done: megabytes(detail.done ?? 0), total: megabytes(detail.total) })
            : t(language, "Making copy…");
    }
    if (step === "check" || step === "check_chd" || step === "check_rvz") {
        return t(language, "Checking it against RA's hash…");
    }
    if (step === "ready") {
        return t(language, "Checking…");
    }
    if (step === "convert_chd") {
        return t(language, "Compressing to CHD… {{pct}}%", { pct: pct ?? 0 });
    }
    if (step === "convert_rvz") {
        return t(language, "Compressing to RVZ… {{pct}}%", { pct: pct ?? 0 });
    }
    if (step === "zip") {
        return t(language, "Compressing to ZIP… {{pct}}%", { pct: pct ?? 0 });
    }
    return t(language, "Saving…");
}

type Phase = "downloading" | "failed" | "ready" | "making" | "done";

type PatchCopyProps = {
    language: LanguageCode;
    gameId: number;
    consoleId: number;
    title: string;
    row: GameHashRow;
    bases: Promise<PatchBaseRow[]>;
    discSet: string[];
    close: () => void;
};

function PatchCopyModal(props: PatchCopyProps) {
    const { language, gameId, consoleId, title, row, bases, discSet, close } = props;
    const jobs = usePatchJobs();
    const running = jobs.job && jobs.job.targetMd5 === row.md5 ? jobs.job : null;
    const [key, setKey] = useState<string | null>(running?.key ?? null);
    const [jobId, setJobId] = useState<string | null>(running?.job ?? null);
    const [startError, setStartError] = useState("");
    const [file, setFile] = useState("");
    const [dest, setDest] = useState("");
    const [startFolder, setStartFolder] = useState("");
    const [option, setOption] = useState<string | null>(null);
    const [optionPicked, setOptionPicked] = useState(false);
    const [fits, setFits] = useState<Record<string, boolean | null>>({});
    const [probedFile, setProbedFile] = useState("");
    const [saveAs, setSaveAs] = useState(true);
    const [dolphinInstalled, setDolphinInstalled] = useState(true);
    const [destWritable, setDestWritable] = useState<boolean | null>(null);
    const [makeWritable, setMakeWritable] = useState(false);
    const [writableFailed, setWritableFailed] = useState(false);
    const [m3uPlan, setM3uPlan] = useState<{ name: string; suggest: boolean; here: boolean; parent: string; parentHas: boolean } | null>(null);
    const [makeM3u, setMakeM3u] = useState(true);
    const [m3uUp, setM3uUp] = useState(false);
    const m3uTouchedRef = useRef(false);
    const [creating, setCreating] = useState(false);
    const [result, setResult] = useState<PatchOutcome | null>(null);
    const [stopArmed, setStopArmed] = useState(false);
    const [defaulted, setDefaulted] = useState(false);
    const [landed, setLanded] = useState(running !== null);
    const seenFetchRef = useRef(false);
    const frameRef = useRef<HTMLDivElement | null>(null);
    const floor = useModalFloor(frameRef, true);
    const keyRef = useRef(key);
    keyRef.current = key;
    const installedHereRef = useRef(false);

    const fetch = key ? jobs.fetches[key] : undefined;
    const job: PatchJobState | null = jobs.job && jobs.job.key === key ? jobs.job : null;
    const options = fetch?.options ?? [];

    useEffect(() => {
        bases.then((rows) => patchCopyDefaults(consoleId, row.name, rows))
            .then((found) => {
                const known = foldersByGame.get(gameId);
                setFile(found?.file ?? "");
                setDest(known?.dest || found?.dest || lastFolders.dest || found?.start || "");
                setStartFolder(found?.start ?? "");
                setDolphinInstalled(found?.dolphinInstalled !== false);
            })
            .catch((e) => logError("patch: finding the file to patch", e))
            .finally(() => setDefaulted(true));
        if (key || !row.patchUrl) {
            return;
        }
        patchFetch(gameId, consoleId, title, row.md5, row.name, row.patchUrl)
            .then((started) => {
                if (started?.key) {
                    setKey(started.key);
                    void refreshPatchJobs();
                }
                else {
                    setStartError(started?.error || "failed");
                }
            })
            .catch((e) => {
                logError("patch: starting the download", e);
                setStartError("failed");
            });
    }, []);

    useEffect(() => () => {
        const current = keyRef.current;
        if (current) {
            void patchRelease(current).catch((e) => logError("patch: releasing the download", e));
            forgetPatchFetch(current);
        }
    }, []);

    useEffect(() => {
        if (!key || fetch?.state !== "ready" || !file) {
            return;
        }
        let live = true;
        patchProbe(key, file)
            .then((probed) => {
                if (!live) {
                    return;
                }
                if (!probed?.options) {
                    setProbedFile(file);
                    return;
                }
                const next: Record<string, boolean | null> = {};
                for (const entry of probed.options) {
                    next[entry.id] = entry.fits;
                }
                setFits(next);
                setProbedFile(file);
                if (!optionPicked && probed.default) {
                    setOption(probed.default);
                }
            })
            .catch((e) => {
                logError("patch: checking which patch fits", e);
                if (live) {
                    setProbedFile(file);
                }
            });
        return () => {
            live = false;
        };
    }, [key, fetch?.state, file]);

    useEffect(() => {
        if (!option && options.length > 0) {
            setOption(options[0].id);
        }
    }, [options.length]);

    useEffect(() => {
        const outcome = fetch?.outcome;
        if (!jobId || !outcome || fetch?.committed || fetch?.outcomeJob !== jobId) {
            return;
        }
        setJobId(null);
        setCreating(false);
        setStopArmed(false);
        if (outcome.stopped) {
            return;
        }
        setResult(outcome);
        if (outcome.ok && outcome.note === "added") {
            noteGameFilesChanged();
        }
    }, [fetch?.outcome, fetch?.committed, fetch?.outcomeJob, jobId]);

    const settled = defaulted && (file === "" || probedFile === file || fetch?.state !== "ready");
    useEffect(() => {
        if (settled && fetch?.state === "ready") {
            setLanded(true);
        }
    }, [settled, fetch?.state]);
    if (fetch) {
        seenFetchRef.current = true;
    }
    const vanished = key !== null && !fetch && !job && seenFetchRef.current;
    const phase: Phase = job || creating
        ? "making"
        : result
            ? "done"
            : fetch?.state === "ready" && (settled || landed)
                ? "ready"
                : fetch?.state === "failed" || startError || vanished
                    ? "failed"
                    : "downloading";

    const chosen = options.find((entry) => entry.id === option) ?? null;
    const suffix = suffixOf(file);
    const chdLabel = suffix === ".chd" || (CHD_SYSTEMS.includes(consoleId) && [".cue", ".gdi", ".iso", ".bin"].includes(suffix));
    const rvzLabel = DOLPHIN_SYSTEMS.includes(consoleId);
    const saveAsLabel = chdLabel ? "Save as CHD" : rvzLabel ? "Save as RVZ" : ZIP_SYSTEMS.includes(consoleId) ? "Save as ZIP" : null;

    useEffect(() => {
        if (saveAsLabel) {
            setSaveAs(foldersByGame.get(gameId)?.saveAs ?? saveAsByFormat.get(saveAsLabel) ?? true);
        }
    }, [saveAsLabel]);
    const needsDolphin = !dolphinInstalled && (DOLPHIN_SOURCES.includes(suffix) || (rvzLabel && saveAs));
    const singleUnfit = options.length === 1 && probedFile === file && fits[options[0].id] === false;
    const knownUnfit = chosen !== null && probedFile === file && fits[chosen.id] === false;
    const canCreate = phase === "ready" && file !== "" && dest !== "" && chosen !== null && !knownUnfit && !needsDolphin
        && (destWritable !== false || makeWritable);

    useEffect(() => {
        setDestWritable(null);
        setMakeWritable(false);
        setWritableFailed(false);
        setM3uPlan(null);
        setM3uUp(foldersByGame.get(gameId)?.m3uUp ?? lastFolders.m3uUp ?? false);
        m3uTouchedRef.current = false;
    }, [dest]);

    useEffect(() => {
        if (!dest || phase !== "ready") {
            return;
        }
        let live = true;
        patchM3uPlan(dest, consoleId, row.name, discSet)
            .then((found) => {
                if (live) {
                    setM3uPlan(found?.m3u ?? null);
                    if (!m3uTouchedRef.current) {
                        setMakeM3u(foldersByGame.get(gameId)?.makeM3u ?? found?.m3u?.suggest ?? false);
                    }
                }
            })
            .catch((e) => logError("patch: checking for the rest of the disc set", e));
        return () => {
            live = false;
        };
    }, [dest, phase === "ready"]);

    const m3uToParent = m3uUp && m3uPlan !== null && m3uPlan.parent !== "";
    const m3uTaken = m3uPlan !== null && (m3uToParent ? m3uPlan.parentHas : m3uPlan.here);

    useEffect(() => {
        if (!dest || phase !== "ready") {
            return;
        }
        let live = true;
        patchDestState(dest)
            .then((state) => {
                if (live) {
                    setDestWritable(state?.writable ?? null);
                }
            })
            .catch((e) => logError("patch: checking the save folder", e));
        return () => {
            live = false;
        };
    }, [dest, phase === "ready"]);

    useLayoutEffect(() => {
        if (!dolphinInstalled || !installedHereRef.current) {
            return;
        }
        installedHereRef.current = false;
        const frame = frameRef.current;
        const doc = frame?.ownerDocument;
        const active = doc?.activeElement;
        if (!frame || (active && active !== doc.body)) {
            return;
        }
        const keys = canCreate ? ["patchcopy:create"]
            : dest === "" ? ["patchcopy:dest", "patchcopy:format"] : ["patchcopy:format", "patchcopy:dest"];
        for (const key of keys) {
            const target = frame.querySelector<HTMLElement>(`[data-focus-key="${key}"]`);
            const control = target?.querySelector<HTMLElement>("button, [tabindex]") ?? target;
            if (control) {
                control.focus();
                return;
            }
        }
    }, [dolphinInstalled]);

    function chooseFile() {
        const from = file ? folderOf(file) : foldersByGame.get(gameId)?.file || lastFolders.file || startFolder;
        const start = from
            ? Promise.resolve(from)
            : multiplayerPickStartFolder().then((found) => found?.folder ?? HOME).catch(() => HOME);
        void start.then((folder) => openPathPicker({
            language,
            prompt: t(language, "File to Patch"),
            startPath: folder,
            includeFiles: true,
            selectFile: true
        }))
            .then((picked) => {
                const next = picked.realpath || picked.path;
                if (!next) {
                    return;
                }
                setFile(next);
                rememberFolders(gameId, { file: folderOf(next) });
            })
            .catch(() => { });
    }

    function pickSourceFolder() {
        const folder = folderOf(file);
        const target = frameRef.current?.querySelector<HTMLElement>('[data-focus-key="patchcopy:dest"]');
        (target?.querySelector<HTMLElement>("button, [tabindex]") ?? target)?.focus();
        setDest(folder);
        rememberFolders(gameId, { dest: folder });
    }

    function chooseDest() {
        openPathPicker({
            language,
            prompt: t(language, "Patched file save location"),
            startPath: dest || startFolder || HOME,
            includeFiles: false,
            includeFolders: true
        })
            .then((picked) => {
                const next = picked.realpath || picked.path;
                if (next) {
                    setDest(next);
                    rememberFolders(gameId, { dest: next });
                }
            })
            .catch(() => { });
    }

    function choosePatch() {
        showPatchOptionPicker({
            language,
            options,
            fits: probedFile === file ? fits : {},
            current: option,
            onPick: (id) => {
                setOption(id);
                setOptionPicked(true);
            }
        });
    }

    function create() {
        if (!key || !chosen || !canCreate) {
            return;
        }
        rememberFolders(gameId, {
            file: folderOf(file),
            dest,
            ...(m3uPlan ? { makeM3u } : {}),
            ...(m3uPlan && makeM3u && m3uPlan.parent !== "" ? { m3uUp } : {}),
            ...(saveAsLabel ? { saveAs } : {})
        });
        if (saveAsLabel) {
            saveAsByFormat.set(saveAsLabel, saveAs);
        }
        setCreating(true);
        setResult(null);
        if (destWritable === false) {
            patchMakeWritable(dest)
                .then((made) => {
                    if (made?.ok) {
                        setDestWritable(true);
                        start(key, chosen.id);
                        return;
                    }
                    setCreating(false);
                    setMakeWritable(false);
                    setWritableFailed(true);
                })
                .catch((e) => {
                    logError("patch: making the save folder writable", e);
                    setCreating(false);
                    setMakeWritable(false);
                    setWritableFailed(true);
                });
            return;
        }
        start(key, chosen.id);
    }

    function start(fetchKey: string, optionId: string) {
        const m3u = m3uPlan && makeM3u && !m3uTaken ? { discs: discSet, up: m3uToParent } : null;
        patchCreate(fetchKey, optionId, file, dest, saveAsLabel !== null ? saveAs : true, m3u)
            .then((started) => {
                if (started?.job) {
                    setJobId(started.job);
                    void refreshPatchJobs();
                    return;
                }
                setCreating(false);
                setResult({ ok: false, code: started?.error || "cant_patch" });
            })
            .catch((e) => {
                logError("patch: starting the copy", e);
                setCreating(false);
                setResult({ ok: false, code: "cant_patch" });
            });
    }

    function stop() {
        if (!stopArmed) {
            setStopArmed(true);
            return;
        }
        setStopArmed(false);
        const id = job?.job ?? jobId;
        if (id) {
            void patchStop(id).catch((e) => logError("patch: stopping the copy", e));
        }
    }

    function back() {
        setResult(null);
    }

    const body = modalBodyStyle(14);
    const dim = { ...modalBodyStyle(), opacity: 0.7 };
    const stepLine = phase === "making" && job
        ? patchStepText(language, job.step, job.pct, job.detail, suffix)
        : phase === "downloading" && fetch
            ? patchStepText(language, fetch.step, fetch.pct, fetch.detail, suffix)
            : phase === "downloading"
                ? t(language, "Downloading patch…")
                : "";
    const fraction = phase === "making"
        ? job && job.pct != null && job.step !== "check" ? job.pct / 100 : null
        : fetch?.pct != null ? fetch.pct / 100 : null;

    function field(label: string, children: ReactNode) {
        return (
            <div style={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: 0 }}>
                <div style={{ ...modalBodyStyle(12), opacity: 0.7, fontWeight: 700 }}>{label}</div>
                {children}
            </div>
        );
    }

    function readyBody() {
        return (
            <>
                {field(t(language, "File to Patch"), (
                    <FocusableItem
                        focusKey="patchcopy:file"
                        focusFallback={["patchcopy:create", "patchcopy:close"]}
                        outerStyle={{ width: "100%", minWidth: 0 }}
                        onClick={chooseFile}
                        bottomSeparator="none"
                    >
                        <div style={{ width: "100%", textAlign: "left", minWidth: 0 }}>
                            <div style={{ overflowWrap: "anywhere", fontWeight: 600 }}>
                                {file ? nameOf(file) : t(language, "Choose a file…")}
                            </div>
                            {file && <div style={{ ...dim, overflowWrap: "anywhere" }}>{shortPath(folderOf(file))}</div>}
                            {singleUnfit && (
                                <div style={{ ...modalBodyStyle(), color: warnAmber }}>{t(language, "This patch doesn't fit this file.")}</div>
                            )}
                        </div>
                    </FocusableItem>
                ))}
                <div style={{ ...body, lineHeight: 1.4, opacity: 0.85 }}>
                    {t(language, "The file here is never touched or altered. A temp copy is made first before applying the patch, and only a new file is made (the patched file).")}
                </div>
                {options.length > 1 && chosen && field(t(language, "Patch to Use"), (
                    <FocusableItem
                        focusKey="patchcopy:patchpick"
                        focusFallback={["patchcopy:file"]}
                        outerStyle={{ width: "100%", minWidth: 0 }}
                        onClick={choosePatch}
                        bottomSeparator="none"
                    >
                        <div style={{ width: "100%", textAlign: "left", minWidth: 0 }}>
                            <div style={{ overflowWrap: "anywhere", fontWeight: 600 }}>{optionLabel(language, chosen)}</div>
                            <div style={{ ...dim, display: "flex", gap: "8px", flexWrap: "wrap" }}>
                                <span>{chosen.format.toUpperCase()}</span>
                                {chosen.folder && <span style={{ overflowWrap: "anywhere" }}>{chosen.folder}</span>}
                                {probedFile === file && fits[chosen.id] === true && (
                                    <span style={{ color: achievementGreen, opacity: 1 }}>{t(language, "✔ Fits your file")}</span>
                                )}
                            </div>
                        </div>
                    </FocusableItem>
                ))}
                {saveAsLabel && (
                    <ToggleRow
                        focusKey="patchcopy:format"
                        focusFallback={["patchcopy:patchpick", "patchcopy:file"]}
                        label={t(language, saveAsLabel)}
                        value={saveAs}
                        onChange={setSaveAs}
                        bottomSeparator="none"
                    />
                )}
                {needsDolphin && (
                    <DolphinInstallLine
                        language={language}
                        installed={dolphinInstalled}
                        focusKey="patchcopy:dolphin"
                        focusFallback={["patchcopy:format", "patchcopy:dest"]}
                        textKey="Dolphin (Flatpak): needed to read GameCube and Wii games · Press to install"
                        textStyle={{ ...body, lineHeight: 1.4 }}
                        promptSize={modalSize(12)}
                        onInstalled={() => {
                            installedHereRef.current = true;
                            setDolphinInstalled(true);
                        }}
                    />
                )}
                {field(t(language, "Patched file save location"), (
                    <FocusableItem
                        focusKey="patchcopy:dest"
                        focusFallback={["patchcopy:create", "patchcopy:close"]}
                        outerStyle={{ width: "100%", minWidth: 0 }}
                        onClick={chooseDest}
                        bottomSeparator="none"
                    >
                        <div style={{ width: "100%", textAlign: "left", overflowWrap: "anywhere", fontWeight: 600 }}>
                            {dest ? shortPath(dest) : t(language, "Choose a file…")}
                        </div>
                    </FocusableItem>
                ))}
                {file !== "" && folderOf(file) !== dest && (
                    <FocusTarget focusKey="patchcopy:usesource" focusFallback={["patchcopy:dest", "patchcopy:close"]} style={{ display: "flex", width: "100%" }}>
                        <DialogButton onClick={pickSourceFolder} style={{ width: "100%" }}>
                            {t(language, "Use Source Location")}
                        </DialogButton>
                    </FocusTarget>
                )}
                {destWritable === false && (
                    <>
                        <div style={{ ...body, color: errorRed, fontWeight: 700 }}>
                            {t(language, writableFailed ? "Couldn't make that folder writable." : "That folder is read-only.")}
                        </div>
                        {!writableFailed && (
                            <>
                                <ToggleRow
                                    focusKey="patchcopy:writable"
                                    focusFallback={["patchcopy:dest", "patchcopy:close"]}
                                    label={t(language, "Make Writable")}
                                    value={makeWritable}
                                    onChange={setMakeWritable}
                                    bottomSeparator="none"
                                />
                                <div style={dim}>{t(language, "Make Writable lets CheevoDeck save there. A synced folder passes the change on to your other devices.")}</div>
                            </>
                        )}
                    </>
                )}
                {m3uPlan && (
                    <>
                        <ToggleRow
                            focusKey="patchcopy:m3u"
                            focusFallback={["patchcopy:dest", "patchcopy:close"]}
                            label={t(language, "Make M3U")}
                            value={makeM3u}
                            onChange={(on) => {
                                m3uTouchedRef.current = true;
                                setMakeM3u(on);
                            }}
                            bottomSeparator="none"
                        />
                        {makeM3u && m3uPlan.parent !== "" && (
                            <ToggleRow
                                focusKey="patchcopy:m3uup"
                                focusFallback={["patchcopy:m3u", "patchcopy:close"]}
                                label={t(language, "Save M3U in Parent Directory")}
                                value={m3uUp}
                                onChange={setM3uUp}
                                bottomSeparator="none"
                            />
                        )}
                        {makeM3u && (
                            <div style={{ ...dim, overflowWrap: "anywhere", color: m3uTaken ? warnAmber : undefined }}>
                                {m3uTaken
                                    ? t(language, "That playlist is already there.")
                                    : t(language, "Playlist: {{path}}", { path: shortPath(`${m3uToParent ? m3uPlan.parent : dest}/${m3uPlan.name}`) })}
                            </div>
                        )}
                    </>
                )}
            </>
        );
    }

    function outcomeBody() {
        if (!result) {
            return null;
        }
        if (result.ok) {
            const note = result.note ? NOTES[result.note] : undefined;
            return (
                <div style={{ display: "flex", flexDirection: "column", gap: "4px", ...body }}>
                    <div style={{ color: result.already ? errorRed : achievementGreen, fontWeight: 700, overflowWrap: "anywhere" }}>
                        {result.already
                            ? t(language, "{{name}} is already in that folder.", { name: result.name ?? "" })
                            : t(language, "Saved as {{name}}", { name: result.name ?? "" })}
                    </div>
                    {result.folder && <div style={{ ...dim, overflowWrap: "anywhere" }}>{t(language, "in {{folder}}", { folder: shortPath(result.folder) })}</div>}
                    {note && <div style={{ ...modalBodyStyle(), color: warnAmber }}>{t(language, note)}</div>}
                    {result.m3u && <div style={{ ...dim, overflowWrap: "anywhere" }}>{t(language, "Playlist saved as {{name}}", { name: result.m3u })}</div>}
                    {result.m3uExists && <div style={{ ...modalBodyStyle(), color: warnAmber }}>{t(language, "That playlist is already there.")}</div>}
                    {result.m3uFailed && <div style={{ ...modalBodyStyle(), color: warnAmber }}>{t(language, "Couldn't write the playlist.")}</div>}
                </div>
            );
        }
        return (
            <div style={{ ...body, color: errorRed, fontWeight: 700 }}>
                {patchFailureText(language, result.code ?? "cant_patch", result.n)}
            </div>
        );
    }

    function footer() {
        const showBack = phase === "done" && result?.ok === false && result.code === "mismatch";
        return (
            <Focusable flow-children="row" style={{ display: "flex", gap: "8px", marginTop: "4px" }}>
                {phase === "ready" && (
                    <FocusTarget focusKey="patchcopy:create" focusFallback={["patchcopy:close"]} style={{ display: "flex", flex: 1, minWidth: 0 }}>
                        <DialogButton onClick={create} disabled={!canCreate} style={{ width: "100%" }}>
                            {t(language, "Create")}
                        </DialogButton>
                    </FocusTarget>
                )}
                {phase === "making" && (
                    <FocusTarget focusKey="patchcopy:stop" focusFallback={["patchcopy:close"]} style={{ display: "flex", flex: 1, minWidth: 0 }}>
                        <DialogButton
                            onClick={stop}
                            onGamepadBlur={() => setStopArmed(false)}
                            style={{ width: "100%", color: stopArmed ? confirmAmber : undefined }}
                        >
                            {stopArmed ? t(language, "Stop making this copy?") : t(language, "Stop")}
                        </DialogButton>
                    </FocusTarget>
                )}
                {showBack && (
                    <FocusTarget focusKey="patchcopy:back" focusFallback={["patchcopy:close"]} style={{ display: "flex", flex: 1, minWidth: 0 }}>
                        <DialogButton onClick={back} style={{ width: "100%" }}>{t(language, "Back")}</DialogButton>
                    </FocusTarget>
                )}
                <FocusTarget focusKey="patchcopy:close" style={{ display: "flex", flex: 1, minWidth: 0 }}>
                    <DialogButton onClick={close} style={{ width: "100%" }}>{t(language, "Close")}</DialogButton>
                </FocusTarget>
            </Focusable>
        );
    }

    const failure = phase === "failed"
        ? patchFailureText(language, fetch?.error || startError || (vanished ? "expired" : "failed"), fetch?.n)
        : "";

    return (
        <ModalRoot onCancel={close} onEscKeypress={close}>
            <SnapshotHotkey language={language} />
            <Focusable ref={frameRef} style={{ display: "flex", flexDirection: "column", gap: "8px", minWidth: 0, minHeight: floor }} scrollIntoViewType={SCROLL_WITH_STEAM_ANIMATION}>
                <Focusable key={phase} style={{ display: "flex", flexDirection: "column", gap: "8px", minWidth: 0, flex: 1 }}>
                    <HeadingStop focusKey="patchcopy:title" autoFocus style={{ fontSize: `${modalSize(20)}px`, fontWeight: 700 }}>
                        {t(language, "Make Patched Copy")}
                    </HeadingStop>
                    <div style={{ ...body, opacity: 0.8, overflowWrap: "anywhere" }}>{row.name || row.md5}</div>
                    {(phase === "downloading" || phase === "making") && (
                        <div style={{ display: "flex", flexDirection: "column", gap: "6px", padding: "8px 0" }}>
                            {phase === "making" && job && job.m > 1 && (
                                <div style={dim}>{t(language, "Step {{n}} of {{m}}", { n: job.n, m: job.m })}</div>
                            )}
                            <div style={body}>{stepLine}</div>
                            <ProgressBar fraction={fraction} />
                        </div>
                    )}
                    {phase === "failed" && <div style={{ ...body, color: errorRed, fontWeight: 700 }}>{failure}</div>}
                    {phase === "ready" && readyBody()}
                    {phase === "done" && outcomeBody()}
                    <div style={{ flex: 1 }} />
                    {footer()}
                </Focusable>
            </Focusable>
        </ModalRoot>
    );
}

type PatchOptionPickerProps = {
    language: LanguageCode;
    options: PatchOption[];
    fits: Record<string, boolean | null>;
    current: string | null;
    onPick: (id: string) => void;
    close: () => void;
};

function pickKey(id: string): string {
    return `patchcopy:pick:${id}`;
}

function PatchOptionPickerModal(props: PatchOptionPickerProps) {
    const { language, options, fits, current, onPick, close } = props;
    const list = useSlidingWindow({
        items: options,
        itemKey: (entry) => entry.id,
        focusKeyFor: (entry) => pickKey(entry.id),
        windowId: "patchcopy:picker",
        heightScope: ["patchcopy:picker", language].join("|"),
        dynamicLoading: true,
        initialRows: ROWS_INITIAL,
        rowStep: ROWS_STEP,
        fullSteps: true,
        prefetchDistance: 4,
        sentinelRootMarginPx: 600,
        resetKey: options.map((entry) => entry.id).join(",")
    });

    return (
        <ModalRoot onCancel={close} onEscKeypress={close}>
            <SnapshotHotkey language={language} />
            <Focusable style={{ display: "flex", flexDirection: "column", gap: "8px", minWidth: 0 }} scrollIntoViewType={SCROLL_WITH_STEAM_ANIMATION}>
                <HeadingStop focusKey="patchcopy:pick:title" autoFocus style={{ fontSize: `${modalSize(20)}px`, fontWeight: 700 }}>
                    {t(language, "Patch to Use")}
                </HeadingStop>
                <Focusable
                    flow-children="column"
                    resetNavOnEntry
                    navEntryPreferPosition={NAV_ENTER_MAINTAIN_Y}
                    style={{ display: "flex", flexDirection: "column", gap: "6px" }}
                >
                    <SlidingWindowRows list={list}>
                        {list.mountedItems.map((entry, index) => {
                            const at = list.start + index;
                            const picked = entry.id === current;
                            return (
                                <FocusableItem
                                    key={entry.id}
                                    focusKey={pickKey(entry.id)}
                                    focusFallback={[
                                        ...(options[at + 1] ? [pickKey(options[at + 1].id)] : []),
                                        ...(options[at - 1] ? [pickKey(options[at - 1].id)] : []),
                                        "patchcopy:pick:close"
                                    ]}
                                    outerStyle={{
                                        width: "100%",
                                        minWidth: 0,
                                        ...(picked ? { outline: `2px solid ${achievementGreen}`, outlineOffset: "-2px", borderRadius: "6px" } : {})
                                    }}
                                    onClick={() => {
                                        onPick(entry.id);
                                        close();
                                    }}
                                    onGamepadFocus={() => list.onItemFocus(at)}
                                    onGamepadDirection={list.guardTopRow(at)}
                                    bottomSeparator="none"
                                >
                                    <div style={{ width: "100%", textAlign: "left", minWidth: 0 }}>
                                        <div style={{ fontWeight: picked ? 700 : 500, overflowWrap: "anywhere" }}>{optionLabel(language, entry)}</div>
                                        <div style={{ ...modalBodyStyle(), opacity: 0.7, display: "flex", gap: "8px", flexWrap: "wrap" }}>
                                            <span>{entry.format.toUpperCase()}</span>
                                            {entry.folder && <span style={{ overflowWrap: "anywhere" }}>{entry.folder}</span>}
                                            {fits[entry.id] === true && (
                                                <span style={{ color: achievementGreen, opacity: 1 }}>{t(language, "✔ Fits your file")}</span>
                                            )}
                                        </div>
                                    </div>
                                </FocusableItem>
                            );
                        })}
                    </SlidingWindowRows>
                </Focusable>
                <Focusable flow-children="row" style={{ display: "flex" }}>
                    <FocusTarget focusKey="patchcopy:pick:close" style={{ display: "flex", flex: 1, minWidth: 0 }}>
                        <DialogButton onClick={close} style={{ width: "100%" }}>{t(language, "Close")}</DialogButton>
                    </FocusTarget>
                </Focusable>
            </Focusable>
        </ModalRoot>
    );
}

function showPatchOptionPicker(options: Omit<PatchOptionPickerProps, "close">) {
    showManagedModal((close) => <PatchOptionPickerModal {...options} close={close} />);
}

export function showPatchCopy(options: Omit<PatchCopyProps, "close">) {
    showManagedModal((close) => <PatchCopyModal {...options} close={close} />);
}

import { DialogButton, Focusable, ModalRoot, TextField } from "@decky/ui";
import React, { useEffect, useMemo, useRef, useState } from "react";

import {
    getFileWatcherExcluded,
    getFileWatcherExcludedRoots,
    getFileWatcherFindingRoots,
    getFileWatcherFindings
} from "../../api";
import { ButtonPrompt } from "../ui/ButtonPrompt";
import { FocusableItem } from "../ui/FocusableItem";
import { SlidingWindowRows } from "../ui/SlidingWindowRows";
import { useSlidingWindow } from "../../hooks/useSlidingWindow";
import { focusHeldRow, useWhenHeld } from "../../hooks/useWhenHeld";
import { useModalBack } from "../../hooks/useModalBack";
import { t, type LanguageCode } from "../../locales";
import type {
    FileWatcherBucket,
    FileWatcherExcludedRow,
    FileWatcherListRow,
    FileWatcherRoot,
    FileWatcherSkippedRoot
} from "../../types";
import { logError } from "../../utils/errors";
import {
    bucketAction,
    bucketConfirm,
    bucketLabel,
    bucketPromptKey,
    skipReasonLabel,
    verifiedAgoLabel
} from "../../utils/fileWatcher";
import { compactButtonStyle, modalBodyStyle, smallTextStyle } from "../../utils/style";
import { getCurrentModalScale, modalSize } from "../../utils/scale";
import { SCROLL_WITH_STEAM_ANIMATION } from "../../utils/steam/scroll";
import { searchKey } from "../../utils/searchText";
import { SnapshotHotkey } from "../ui/SnapshotHotkey";

const INITIAL_ROWS = 40;
const ROW_STEP = 40;
const ROW_LOAD_AHEAD = 12;
const SENTINEL_ROOT_MARGIN_PX = 600;

const FETCH_PAGE_ROWS = 1000;

const MAX_LOADED_ROWS = 20000;

const ALL_ROOTS_ID = -1;
const NAV_ENTER_MAINTAIN_Y = 3;
const NO_ROOT_GROUPS: RootGroup[] = [];

const NO_ROWS: FileWatcherListRow[] = [];

function findingFocusKey(row: FileWatcherListRow): string {
    return `filewatcher:finding:${row.rootId}:${row.relPath}`;
}

type Step = "roots" | "rows";

type RootGroup = {
    rootId: number;
    label: string;
    count: number;
    dirs: number;
    files: number;
};

type RootCount = { rootId: number; count: number; dirs: number; files: number };

function rootsFetcher(bucket: FileWatcherBucket): () => Promise<RootCount[]> {
    if (bucket === "excluded") {
        return async () => (await getFileWatcherExcludedRoots())?.roots ?? [];
    }
    return async () => ((await getFileWatcherFindingRoots(bucket))?.roots ?? [])
        .map((row) => ({ rootId: row.rootId, count: row.count, dirs: 0, files: row.count }));
}

function pageFetcher(bucket: FileWatcherBucket) {
    if (bucket === "excluded") {
        return (limit: number, rootId: number | null, afterRootId: number, afterRelPath: string) =>
            getFileWatcherExcluded(limit, rootId, afterRootId, afterRelPath);
    }
    return (limit: number, rootId: number | null, afterRootId: number, afterRelPath: string) =>
        getFileWatcherFindings(bucket, limit, rootId, afterRootId, afterRelPath);
}

export type FileWatcherFindingsModalProps = {
    language: LanguageCode;
    bucket: FileWatcherBucket;
    roots: FileWatcherRoot[];
    skipped: FileWatcherSkippedRoot[];
    onDismiss: (rootId: number, relPath: string, action: "accept" | "forget") => void | Promise<void>;
    close: () => void;
};

export function FileWatcherFindingsModal(props: FileWatcherFindingsModalProps) {
    const { language, bucket, roots, close } = props;

    const [step, setStep] = useState<Step>("roots");
    const [rootGroups, setRootGroups] = useState<RootGroup[] | null>(null);
    const [selectedRoot, setSelectedRoot] = useState<RootGroup | null>(null);
    const [loadTarget, setLoadTarget] = useState<{ group: RootGroup | null } | null>(null);
    const [rows, setRows] = useState<FileWatcherListRow[]>([]);
    const [loadingRows, setLoadingRows] = useState(false);
    const [truncated, setTruncated] = useState(false);
    const [query, setQuery] = useState("");
    const [armedKey, setArmedKey] = useState<string | null>(null);

    const bodyRef = useRef<HTMLDivElement | null>(null);
    const focusedTopForStepRef = useRef<Step | null>(null);
    const returnRootKeyRef = useRef<string | null>(null);

    const labelsById = useMemo(() => {
        const map = new Map<number, string>();
        for (const root of roots) {
            map.set(root.id, root.label);
        }
        return map;
    }, [roots]);

    const pathsById = useMemo(() => {
        const map = new Map<number, string>();
        for (const root of roots) {
            map.set(root.id, root.path);
        }
        return map;
    }, [roots]);

    useEffect(() => {
        if (bucket === "skipped") {
            return;
        }
        let cancelled = false;
        void (async () => {
            try {
                const result = await rootsFetcher(bucket)();
                if (cancelled) {
                    return;
                }
                const groups = result.map((row) => ({
                    rootId: row.rootId,
                    label: labelsById.get(row.rootId) ?? String(row.rootId),
                    count: row.count,
                    dirs: row.dirs,
                    files: row.files
                }));
                groups.sort((a, b) => a.label.localeCompare(b.label, language, { sensitivity: "base" }));
                setRootGroups(groups);
                if (groups.length <= 1) {
                    setLoadTarget({ group: groups[0] ?? null });
                }
            }
            catch (e) {
                logError("fileWatcherFindingRoots", e);
                setRootGroups([]);
                setLoadTarget({ group: null });
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [bucket, labelsById, language]);

    useEffect(() => {
        if (loadTarget === null || bucket === "skipped") {
            return;
        }
        let cancelled = false;
        let shown = false;
        setTruncated(false);
        setLoadingRows(true);
        const show = (collected: FileWatcherListRow[]) => {
            if (!shown) {
                shown = true;
                setSelectedRoot(loadTarget.group);
                setStep("rows");
            }
            setRows([...collected]);
        };
        void (async () => {
            const collected: FileWatcherListRow[] = [];
            const fetchPage = pageFetcher(bucket);
            const group = loadTarget.group;
            const rootId = group && group.rootId !== ALL_ROOTS_ID ? group.rootId : null;
            try {
                let afterRootId = 0;
                let afterRelPath = "";
                while (!cancelled && collected.length < MAX_LOADED_ROWS) {
                    const page = await fetchPage(
                        FETCH_PAGE_ROWS,
                        rootId,
                        afterRootId,
                        afterRelPath
                    );
                    const batch = page?.rows ?? [];
                    collected.push(...batch);
                    if (cancelled) {
                        return;
                    }
                    show(collected);
                    if (batch.length < FETCH_PAGE_ROWS) {
                        return;
                    }
                    const last = batch[batch.length - 1];
                    afterRootId = last.rootId;
                    afterRelPath = last.relPath;
                }
                if (!cancelled) {
                    setTruncated(true);
                }
            }
            catch (e) {
                logError("fileWatcherFindingsPage", e);
            }
            finally {
                if (!cancelled) {
                    if (!shown) {
                        show(collected);
                    }
                    setLoadingRows(false);
                }
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [loadTarget, bucket]);

    useEffect(() => {
        if (focusedTopForStepRef.current === step) {
            return;
        }
        const root = bodyRef.current;
        if (!root) {
            return;
        }
        const prefix = step === "roots" ? "filewatcher:findroot:" : "filewatcher:finding:";
        const back = step === "roots" ? returnRootKeyRef.current : null;
        const first = ((back && root.querySelector(`[data-focus-key="${back}"] button, [data-focus-key="${back}"] [tabindex]`))
            || root.querySelector(`[data-focus-key^="${prefix}"] button, [data-focus-key^="${prefix}"] [tabindex]`)) as HTMLElement | null;
        if (!first) {
            return;
        }
        focusedTopForStepRef.current = step;
        returnRootKeyRef.current = null;
        first.focus();
    }, [step, rootGroups, rows.length]);

    const rowKeys = useMemo(() => rows.map((row) => searchKey(row.relPath)), [rows]);

    const filteredRows = useMemo(() => {
        const trimmed = searchKey(query.trim());
        if (!trimmed) {
            return rows;
        }
        return rows.filter((_row, index) => rowKeys[index].includes(trimmed));
    }, [rows, rowKeys, query]);

    const rowsShown = step === "rows";
    const windowRows = rowsShown ? filteredRows : NO_ROWS;
    const rowWindow = useSlidingWindow({
        items: windowRows,
        itemKey: (row) => `${row.rootId}:${row.relPath}`,
        focusKeyFor: findingFocusKey,
        windowId: "filewatcher:findings",
        heightScope: ["filewatcher:findings", getCurrentModalScale(), language].join("|"),
        dynamicLoading: true,
        initialRows: INITIAL_ROWS,
        rowStep: ROW_STEP,
        fullSteps: true,
        prefetchDistance: ROW_LOAD_AHEAD,
        sentinelRootMarginPx: SENTINEL_ROOT_MARGIN_PX,
        resetKey: `${windowRows.length > 0}|${selectedRoot?.rootId ?? ""}|${query}`,
        debugLabel: "filewatcher:findings"
    });

    const whenRowHeld = useWhenHeld(rowWindow, windowRows, findingFocusKey);

    const action = bucketAction(bucket);

    async function handleRowPress(row: FileWatcherListRow) {
        if (!action) {
            return;
        }
        const key = `${row.rootId}:${row.relPath}`;
        if (armedKey !== key) {
            setArmedKey(key);
            return;
        }
        setArmedKey(null);
        const at = filteredRows.findIndex((item) => `${item.rootId}:${item.relPath}` === key);
        const heir = filteredRows[at + 1] ?? filteredRows[at - 1];
        setRows((current) => current.filter((item) => `${item.rootId}:${item.relPath}` !== key));
        if (heir) {
            whenRowHeld(findingFocusKey(heir), () => focusHeldRow(rowWindow, findingFocusKey(heir)), findingFocusKey(row));
        }
        await props.onDismiss(row.rootId, row.relPath, action);
    }

    function handlePickRoot(group: RootGroup) {
        if (loadTarget !== null && step === "roots") {
            return;
        }
        focusedTopForStepRef.current = null;
        setLoadTarget({ group });
        setQuery("");
    }

    function handleBackToRoots() {
        focusedTopForStepRef.current = null;
        returnRootKeyRef.current = selectedRoot ? `filewatcher:findroot:${selectedRoot.rootId}` : null;
        setLoadTarget(null);
        setSelectedRoot(null);
        setStep("roots");
        setQuery("");
        setArmedKey(null);
    }

    function stepBack(): boolean {
        if (step !== "rows" || (rootGroups?.length ?? 0) <= 1) {
            return false;
        }
        handleBackToRoots();
        return true;
    }

    const handleCancel = useModalBack(stepBack, close);

    const rowPressRef = useRef(handleRowPress);
    rowPressRef.current = handleRowPress;
    const rowFocusRef = useRef(rowWindow.onItemFocus);
    rowFocusRef.current = rowWindow.onItemFocus;

    const findingRowList = useMemo<FindingRowListProps>(() => ({
        bucket,
        language,
        onPress: (row) => {
            void rowPressRef.current(row);
        },
        onRowFocus: (index) => {
            rowFocusRef.current(index);
        }
    }), [bucket, language]);

    const showRootStep = step === "roots" && (rootGroups?.length ?? 0) > 1;

    return (
        <ModalRoot onCancel={handleCancel} onEscKeypress={handleCancel}>
            <SnapshotHotkey language={language} />
            <Focusable scrollIntoViewType={SCROLL_WITH_STEAM_ANIMATION}>
                <div style={{ fontSize: `${modalSize(20)}px`, fontWeight: 700, marginBottom: "12px" }}>
                    {bucketLabel(bucket, language)}
                </div>

                {bucket === "excluded" && (
                    <div style={{ ...modalBodyStyle(), marginBottom: "10px" }}>
                        {t(language, "help_file_watcher_excluded")}
                    </div>
                )}

                <div ref={bodyRef}>
                    {bucket === "skipped" && (
                        <SkippedList
                            language={language}
                            skipped={props.skipped}
                            labelsById={labelsById}
                            pathsById={pathsById}
                        />
                    )}

                    {bucket !== "skipped" && showRootStep && (
                        <RootStep
                            groups={rootGroups ?? NO_ROOT_GROUPS}
                            language={language}
                            showFolders={bucket === "excluded"}
                            openFirst={returnRootKeyRef.current ?? undefined}
                            onPick={handlePickRoot}
                        />
                    )}

                    {bucket !== "skipped" && step === "rows" && (
                        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                            {(rootGroups?.length ?? 0) > 1 && (
                                <Focusable
                                    style={{ display: "flex", gap: "8px", alignItems: "center" }}
                                    flow-children="row"
                                >
                                    <div data-focus-key="filewatcher:finding:back-to-roots">
                                        <DialogButton onClick={handleBackToRoots} style={compactButtonStyle}>
                                            {t(language, "← Directories")}
                                        </DialogButton>
                                    </div>
                                    <div style={{ fontWeight: 700, minWidth: 0, wordBreak: "break-word" }}>
                                        {selectedRoot?.label ?? t(language, "All files")}
                                    </div>
                                </Focusable>
                            )}

                            <TextField
                                value={query}
                                onChange={(e: any) => setQuery(e?.target?.value ?? "")}
                            />

                            {loadingRows && (
                                <div style={modalBodyStyle()}>
                                    {t(language, "Loaded {{count}} so far...", { count: rows.length })}
                                </div>
                            )}
                            {truncated && (
                                <div style={modalBodyStyle()}>
                                    {t(language, "Showing the first {{count}} files. Narrow the search to find a particular one.", {
                                        count: MAX_LOADED_ROWS
                                    })}
                                </div>
                            )}

                            {
    }
                            {!loadingRows && filteredRows.length === 0 && (
                                <div style={modalBodyStyle()}>
                                    {t(language, query.trim()
                                        ? "Nothing here matches what you typed."
                                        : "There's nothing in here.")}
                                </div>
                            )}

                            <SlidingWindowRows list={rowWindow}>
                                {rowWindow.mountedItems.map((row, index) => (
                                    <div key={`${row.rootId}:${row.relPath}`} style={{ paddingBottom: "4px" }}>
                                        <FindingRow
                                            row={row}
                                            rootPath={pathsById.get(row.rootId) ?? ""}
                                            armed={armedKey === `${row.rootId}:${row.relPath}`}
                                            index={rowWindow.start + index}
                                            list={findingRowList}
                                            onGamepadDirection={rowWindow.guardTopRow(rowWindow.start + index)}
                                        />
                                    </div>
                                ))}
                            </SlidingWindowRows>
                        </div>
                    )}
                </div>

                <Focusable
                    style={{ display: "flex", justifyContent: "flex-start", gap: "8px", marginTop: "16px" }}
                    flow-children="row"
                >
                    <DialogButton onClick={close}>{t(language, "Cancel")}</DialogButton>
                </Focusable>
            </Focusable>
        </ModalRoot>
    );
}

type RootStepProps = {
    groups: RootGroup[];
    language: LanguageCode;
    showFolders: boolean;
    openFirst?: string;
    onPick: (group: RootGroup) => void;
};

function RootStep(props: RootStepProps) {
    const { groups, language, showFolders, onPick } = props;

    const rootWindow = useSlidingWindow({
        items: groups,
        itemKey: (group) => String(group.rootId),
        focusKeyFor: (group) => `filewatcher:findroot:${group.rootId}`,
        windowId: "filewatcher:findroots",
        heightScope: ["filewatcher:findroots", getCurrentModalScale(), language, showFolders].join("|"),
        dynamicLoading: true,
        initialRows: INITIAL_ROWS,
        rowStep: ROW_STEP,
        fullSteps: true,
        prefetchDistance: ROW_LOAD_AHEAD,
        sentinelRootMarginPx: SENTINEL_ROOT_MARGIN_PX,
        resetKey: `filewatcher:findroots:${groups.length > 0}`,
        openFirst: props.openFirst
    });

    const allFiles = useMemo<RootGroup>(() => ({
        rootId: ALL_ROOTS_ID,
        label: t(language, "All files"),
        count: groups.reduce((total, group) => total + group.count, 0),
        dirs: groups.reduce((total, group) => total + group.dirs, 0),
        files: groups.reduce((total, group) => total + group.files, 0)
    }), [groups, language]);

    return (
        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
            <div style={{ ...modalBodyStyle(), fontWeight: 700 }}>
                {t(language, "Pick a directory")}
            </div>
            <RootRow
                group={allFiles}
                language={language}
                showFolders={showFolders}
                onPick={onPick}
            />
            <Focusable
                flow-children="column"
                resetNavOnEntry
                navEntryPreferPosition={NAV_ENTER_MAINTAIN_Y}
                style={{ display: "flex", flexDirection: "column" }}
            >
                <SlidingWindowRows list={rootWindow}>
                    {rootWindow.mountedItems.map((group, i) => (
                        <div key={group.rootId} style={{ paddingBottom: "4px" }}>
                            <RootRow
                                group={group}
                                language={language}
                                showFolders={showFolders}
                                onPick={onPick}
                                onGamepadFocus={() => rootWindow.onItemFocus(rootWindow.start + i)}
                                onGamepadDirection={rootWindow.guardTopRow(rootWindow.start + i)}
                            />
                        </div>
                    ))}
                </SlidingWindowRows>
            </Focusable>
        </div>
    );
}

type RootRowProps = {
    group: RootGroup;
    language: LanguageCode;
    showFolders: boolean;
    onPick: (group: RootGroup) => void;
    onGamepadFocus?: () => void;
    onGamepadDirection?: (evt: { detail?: { button?: number } }) => boolean | void;
};

function RootRow(props: RootRowProps) {
    const { group, language } = props;
    const subLabel = props.showFolders
        ? `${t(language, "{{count}} files", { count: group.files })} · ${t(language, "{{count}} folders", { count: group.dirs })}`
        : t(language, "{{count}} files", { count: group.count });
    return (
        <FocusableItem
            focusKey={`filewatcher:findroot:${group.rootId}`}
            onClick={() => props.onPick(group)}
            onGamepadFocus={props.onGamepadFocus}
            onGamepadDirection={props.onGamepadDirection}
            outerStyle={{ width: "100%", minWidth: 0 }}
            bottomSeparator="none"
        >
            <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: "2px", textAlign: "left" }}>
                <div style={{ fontWeight: 800, minWidth: 0, wordBreak: "break-word" }}>{group.label}</div>
                <div style={{ ...smallTextStyle(), opacity: 1 }}>
                    {subLabel}
                </div>
            </div>
        </FocusableItem>
    );
}

type FindingRowListProps = {
    bucket: FileWatcherBucket;
    language: LanguageCode;
    onPress: (row: FileWatcherListRow) => void;
    onRowFocus: (index: number) => void;
};

type FindingRowProps = {
    row: FileWatcherListRow;
    rootPath: string;
    armed: boolean;
    index: number;
    list: FindingRowListProps;
    onGamepadDirection?: (evt: { detail?: { button?: number } }) => boolean | void;
};

const FindingRow = React.memo(function FindingRow(props: FindingRowProps) {
    const { row, rootPath, armed, list } = props;
    const { bucket, language } = list;
    const name = row.relPath.split("/").pop() || row.relPath;
    const fullPath = rootPath ? `${rootPath}/${row.relPath}` : row.relPath;
    const promptKey = "rule" in row || armed ? "" : bucketPromptKey(bucket);
    const prompt: React.ReactNode = "rule" in row
        ? excludedRowNote(row, language)
        : armed
            ? bucketConfirm(bucket, language)
            : (promptKey
                ? <ButtonPrompt language={language} textKey={promptKey} button="a" fontSize={12} inline />
                : null);

    function handlePress() {
        list.onPress(row);
    }

    function handleFocus() {
        list.onRowFocus(props.index);
    }

    return (
        <FocusableItem
            focusKey={`filewatcher:finding:${row.rootId}:${row.relPath}`}
            onClick={handlePress}
            onFocus={handleFocus}
            onGamepadFocus={handleFocus}
            onGamepadDirection={props.onGamepadDirection}
            outerStyle={{ width: "100%", minWidth: 0 }}
            bottomSeparator="none"
        >
            <div
                style={{
                    width: "100%",
                    display: "flex",
                    flexDirection: "column",
                    gap: "2px",
                    textAlign: "left",
                    minWidth: 0
                }}
            >
                <div style={{ fontWeight: 800, minWidth: 0, wordBreak: "break-word" }}>{name}</div>
                <div style={{ ...smallTextStyle(), minWidth: 0, wordBreak: "break-all" }}>{fullPath}</div>
                {prompt && (
                    <div style={{ ...smallTextStyle(), opacity: 1, fontWeight: armed ? 700 : 400 }}>
                        {prompt}
                    </div>
                )}
            </div>
        </FocusableItem>
    );
});

function excludedRowNote(row: FileWatcherExcludedRow, language: LanguageCode): string {
    const by = t(language, "Ignored by {{rule}}", { rule: row.rule });
    if (!row.isDir) {
        return by;
    }
    return `${by} — ${t(language, "folder, contents not scanned")}`;
}

type SkippedListProps = {
    language: LanguageCode;
    skipped: FileWatcherSkippedRoot[];
    labelsById: Map<number, string>;
    pathsById: Map<number, string>;
};

function SkippedList(props: SkippedListProps) {
    const { language, skipped, labelsById, pathsById } = props;

    const skippedWindow = useSlidingWindow({
        items: skipped,
        itemKey: (row) => String(row.rootId),
        focusKeyFor: (row) => `filewatcher:skipped:${row.rootId}`,
        windowId: "filewatcher:skipped",
        heightScope: ["filewatcher:skipped", getCurrentModalScale(), language].join("|"),
        dynamicLoading: true,
        initialRows: INITIAL_ROWS,
        rowStep: ROW_STEP,
        fullSteps: true,
        prefetchDistance: ROW_LOAD_AHEAD,
        sentinelRootMarginPx: SENTINEL_ROOT_MARGIN_PX,
        resetKey: `filewatcher:skipped:${skipped.length > 0}`
    });

    if (skipped.length === 0) {
        return <div style={modalBodyStyle()}>{t(language, "Every directory was reachable.")}</div>;
    }

    return (
        <Focusable
            flow-children="column"
            resetNavOnEntry
            navEntryPreferPosition={NAV_ENTER_MAINTAIN_Y}
            style={{ display: "flex", flexDirection: "column" }}
        >
            <SlidingWindowRows list={skippedWindow}>
                {skippedWindow.mountedItems.map((row, i) => (
                    <div key={row.rootId} style={{ paddingBottom: "4px" }}>
                        <FocusableItem
                            focusKey={`filewatcher:skipped:${row.rootId}`}
                            onGamepadFocus={() => skippedWindow.onItemFocus(skippedWindow.start + i)}
                            onGamepadDirection={skippedWindow.guardTopRow(skippedWindow.start + i)}
                            outerStyle={{ width: "100%", minWidth: 0 }}
                            bottomSeparator="none"
                        >
                            <div
                                style={{
                                    width: "100%",
                                    display: "flex",
                                    flexDirection: "column",
                                    gap: "2px",
                                    textAlign: "left",
                                    minWidth: 0
                                }}
                            >
                                <div style={{ fontWeight: 800, minWidth: 0, wordBreak: "break-word" }}>
                                    {labelsById.get(row.rootId) ?? String(row.rootId)}
                                </div>
                                <div style={{ ...smallTextStyle(), minWidth: 0, wordBreak: "break-all" }}>
                                    {pathsById.get(row.rootId) ?? ""}
                                </div>
                                <div style={{ ...smallTextStyle(), opacity: 1 }}>
                                    {`${skipReasonLabel(row.reason, language)} · ${t(language, "{{count}} files", { count: row.fileCount })} · ${verifiedAgoLabel(row.lastOkAt, language)}`}
                                </div>
                            </div>
                        </FocusableItem>
                    </div>
                ))}
            </SlidingWindowRows>
        </Focusable>
    );
}

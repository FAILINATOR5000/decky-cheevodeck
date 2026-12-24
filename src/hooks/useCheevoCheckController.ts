import { useCallback, useEffect, useRef, useState } from "react";

import {
    cancelCheevoCheckScan,
    clearCheevoCheckHashCache,
    getCheevoCheckScanStatus,
    getCheevoCheckState,
    saveCheevoCheckReport,
    saveEsDeLink,
    startCheevoCheckDownload,
    startCheevoCheckScan
} from "../api";
import { t, type LanguageCode } from "../locales";
import { forgetEsDeInfo } from "./useEsDeInfo";
import type { CheevoCheckState, EsDeLink } from "../types";
import { logError } from "../utils/errors";
import { AFTER_DIALOG_TOAST_DELAY_MS, showToastAfter } from "../utils/delayedToast";
import { quickAccessIsHidden } from "../utils/quickAccess";
import { openPathPicker } from "../components/pickers/FilePickerModal";
import { confirmFolderSystems, folderPickedThisSession } from "../components/cheevocheck/FolderSystemsModal";
import { landOnTop, lastFocusedKey } from "../focusRecords";
import { useLatestRef } from "./useLatestRef";

const KEEPS_ITS_PLACE = new Set(["cheevocheck:back", "cheevocheck:guide"]);

type UseCheevoCheckControllerArgs = {
    isActive: boolean;
    language: LanguageCode;
};

const RUNNING_POLL_MS = 1000;

export function useCheevoCheckController({ isActive, language }: UseCheevoCheckControllerArgs) {
    const [state, setState] = useState<CheevoCheckState | null>(null);
    const stateRef = useLatestRef(state);
    const [loaded, setLoaded] = useState(false);
    const [starting, setStarting] = useState(false);
    const [cancelling, setCancelling] = useState(false);
    const [savingReport, setSavingReport] = useState(false);

    const loadingRef = useRef(false);

    const reload = useCallback(async () => {
        loadingRef.current = true;
        try {
            const next = await getCheevoCheckState();
            setState(next ?? null);
        }
        catch (e) {
            logError("getCheevoCheckState", e);
        }
        finally {
            loadingRef.current = false;
            setLoaded(true);
        }
    }, []);

    useEffect(() => {
        if (!isActive) {
            return;
        }
        void reload();
    }, [isActive, reload]);

    const pollScan = useCallback(async () => {
        loadingRef.current = true;
        try {
            const status = await getCheevoCheckScanStatus();
            if (!status.running && status.scheduled) {
                if (stateRef.current?.running) {
                    await reload();
                }
                return;
            }
            if (!status.running) {
                await reload();
                return;
            }
            const before = stateRef.current;
            const focused = lastFocusedKey();
            if (before && !before.running && before.scheduled
                && focused?.startsWith("cheevocheck:") && !KEEPS_ITS_PLACE.has(focused)) {
                landOnTop("cheevoCheck", "cheevocheck:back");
            }
            setState((current) => {
                if (!current) {
                    return current;
                }
                return {
                    ...current,
                    running: true,
                    error: status.error ?? null,
                    progress: status.progress ?? null
                };
            });
        }
        catch (e) {
            logError("getCheevoCheckScanStatus", e);
        }
        finally {
            loadingRef.current = false;
        }
    }, [reload]);

    useEffect(() => {
        if (!isActive || !(state?.running || state?.scheduled)) {
            return;
        }
        const timer = window.setInterval(() => {
            if (quickAccessIsHidden() || loadingRef.current) {
                return;
            }
            void pollScan();
        }, RUNNING_POLL_MS);
        return () => window.clearInterval(timer);
    }, [isActive, state?.running, state?.scheduled, pollScan]);

    const cancelScan = useCallback(async () => {
        setCancelling(true);
        try {
            await cancelCheevoCheckScan();
        }
        catch (e) {
            logError("cancelCheevoCheckScan", e);
            setCancelling(false);
        }
    }, []);

    useEffect(() => {
        if (!state?.running) {
            setCancelling(false);
        }
    }, [state?.running]);

    const startScan = useCallback(async (offline: boolean) => {
        try {
            let root = folderPickedThisSession() ?? (state?.startDirKnown ? state.startDir : "");
            if (!root) {
                const picked = await openPathPicker({
                    language,
                    prompt: t(language, "Choose your ROMs collection folder"),
                    startPath: state?.startDir ?? "/home/deck",
                    includeFiles: false,
                    includeFolders: true
                });
                root = picked.realpath || picked.path;
            }
            if (!root) {
                return;
            }
            const choice = await confirmFolderSystems({
                language,
                root,
                offline,
                dolphinInstalled: Boolean(state?.dolphinInstalled)
            });
            if (!choice) {
                return;
            }
            setStarting(true);
            await startCheevoCheckScan(choice.root, offline);
            await reload();
        }
        catch {
        }
        finally {
            setStarting(false);
        }
    }, [language, reload, state?.startDir, state?.startDirKnown, state?.dolphinInstalled]);

    const startDownload = useCallback(async () => {
        try {
            const started = await startCheevoCheckDownload();
            if (started.ok) {
                setState((current) => current && {
                    ...current,
                    running: true,
                    error: null,
                    progress: { phase: "download", done: 0, total: 0 }
                });
                landOnTop("cheevoCheck", "cheevocheck:cancel");
            }
        }
        catch (e) {
            logError("startCheevoCheckDownload", e);
        }
        await reload();
    }, [reload]);

    const saveReport = useCallback(async (report: string) => {
        let folder: string | undefined;
        try {
            const picked = await openPathPicker({
                language,
                prompt: t(language, "Choose where to save the report."),
                startPath: "/home/deck/Downloads",
                includeFiles: false,
                includeFolders: true
            });
            folder = picked.realpath || picked.path;
        }
        catch {
            return;
        }
        if (!folder) {
            return;
        }

        setSavingReport(true);
        try {
            const saved = await saveCheevoCheckReport(folder, report);
            showToastAfter(
                saved.ok
                    ? { title: t(language, "Report saved"), body: saved.name ?? "" }
                    : { title: t(language, "Report not saved"), body: t(language, "Couldn't save there. Pick another folder.") },
                AFTER_DIALOG_TOAST_DELAY_MS
            );
        }
        catch (e) {
            logError("saveCheevoCheckReport", e);
            showToastAfter({
                title: t(language, "Report not saved"),
                body: t(language, "Couldn't save there. Pick another folder.")
            }, AFTER_DIALOG_TOAST_DELAY_MS);
        }
        finally {
            setSavingReport(false);
        }
    }, [language]);

    const clearHashCache = useCallback(async () => {
        try {
            await clearCheevoCheckHashCache();
        }
        catch (e) {
            logError("clearCheevoCheckHashCache", e);
        }
        await reload();
    }, [reload]);

    const showEsDe = useCallback((esDe: EsDeLink) => {
        forgetEsDeInfo();
        setState((current) => current && { ...current, esDe });
    }, []);

    const pickEsDeFolder = useCallback(async () => {
        let folder: string;
        try {
            const picked = await openPathPicker({
                language,
                prompt: t(language, "Choose your ES-DE folder"),
                startPath: stateRef.current?.esDe?.linked ? stateRef.current.esDe.folder : "/home/deck",
                includeFiles: false,
                includeFolders: true
            });
            folder = picked.realpath || picked.path;
        }
        catch {
            return;
        }
        try {
            const saved = await saveEsDeLink(true, folder);
            if (saved.esDe) {
                showEsDe(saved.esDe);
                return;
            }
        }
        catch (e) {
            logError("saveEsDeLink", e);
            return;
        }
        showToastAfter({
            title: t(language, "That isn't ES-DE's folder"),
            body: t(language, "Pick the folder named ES-DE. It has the settings and gamelists folders in it.")
        }, AFTER_DIALOG_TOAST_DELAY_MS);
    }, [language, showEsDe]);

    const linkEsDe = useCallback(async (linked: boolean) => {
        try {
            const saved = await saveEsDeLink(linked);
            if (saved.esDe) {
                showEsDe(saved.esDe);
                return;
            }
        }
        catch (e) {
            logError("saveEsDeLink", e);
            return;
        }
        await pickEsDeFolder();
    }, [pickEsDeFolder, showEsDe]);

    const dolphinInstalledNow = useCallback(() => {
        setState((current) => current && { ...current, dolphinInstalled: true });
        void reload();
    }, [reload]);

    return {
        state,
        loaded,
        starting,
        cancelling,
        savingReport,
        startScan,
        startDownload,
        cancelScan,
        saveReport,
        clearHashCache,
        linkEsDe,
        pickEsDeFolder,
        dolphinInstalledNow
    };
}

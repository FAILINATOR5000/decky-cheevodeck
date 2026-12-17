import { useCallback, useEffect, useRef, useState } from "react";
import { downloadGamePatch, getGameHashes, type GameHashRow } from "../api";
import { t, type LanguageCode } from "../locales";
import { openPathPicker } from "../components/pickers/FilePickerModal";
import { logError } from "../utils/errors";
import { AFTER_DIALOG_TOAST_DELAY_MS, showToastAfter } from "../utils/delayedToast";

export type UseGameHashesControllerOptions = {
    isActive: boolean;
    gameId: number | null;
    language: LanguageCode;
};

const hashesByGame = new Map<number, GameHashRow[]>();
const HASHES_KEPT = 50;

function knownHashes(gameId: number): GameHashRow[] | undefined {
    const rows = hashesByGame.get(gameId);
    if (rows) {
        hashesByGame.delete(gameId);
        hashesByGame.set(gameId, rows);
    }
    return rows;
}

function rememberHashes(gameId: number, rows: GameHashRow[]) {
    hashesByGame.delete(gameId);
    hashesByGame.set(gameId, rows);
    for (const oldest of hashesByGame.keys()) {
        if (hashesByGame.size <= HASHES_KEPT) {
            break;
        }
        hashesByGame.delete(oldest);
    }
}

export function gameHashRows(gameId: number): Promise<GameHashRow[]> {
    const known = knownHashes(gameId);
    if (known) {
        return Promise.resolve(known);
    }
    return getGameHashes(gameId).then((result) => {
        const rows = result?.results ?? [];
        if (!result?.needsSettings && !result?.error) {
            rememberHashes(gameId, rows);
        }
        return rows;
    });
}

export function useGameHashesController(options: UseGameHashesControllerOptions) {
    const { isActive, gameId, language } = options;

    const [results, setResults] = useState<GameHashRow[]>(() => (gameId != null ? knownHashes(gameId) : undefined) ?? []);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [needsSettings, setNeedsSettings] = useState(false);
    const [hashesForGameId, setHashesForGameId] = useState<number | null>(() => gameId != null && knownHashes(gameId) !== undefined ? gameId : null);

    const [downloadingMd5, setDownloadingMd5] = useState<string | null>(null);

    const runIdRef = useRef(0);

    useEffect(() => {
        if (gameId === hashesForGameId) {
            return;
        }
        const known = gameId != null ? knownHashes(gameId) : undefined;
        runIdRef.current += 1;
        setLoading(false);
        setResults(known ?? []);
        setError(null);
        setNeedsSettings(false);
        setHashesForGameId(known ? gameId : null);
    }, [gameId, hashesForGameId]);

    const loadHashes = useCallback(async () => {
        if (gameId == null) {
            return;
        }
        const targetId = gameId;
        const runId = runIdRef.current + 1;
        runIdRef.current = runId;
        const owned = () => runIdRef.current === runId;

        const known = knownHashes(targetId);
        if (known) {
            setResults(known);
            setHashesForGameId(targetId);
            return;
        }

        setLoading(true);
        setError(null);
        setResults([]);

        try {
            const result = await getGameHashes(targetId);
            if (!result.needsSettings && !result.error) {
                rememberHashes(targetId, result.results ?? []);
            }
            if (!owned()) {
                return;
            }
            if (result.needsSettings) {
                setNeedsSettings(true);
                return;
            }
            setResults(knownHashes(targetId) ?? result.results ?? []);
            setHashesForGameId(targetId);
            if (result.error) {
                setError(result.error);
            }
        } catch (e: any) {
            if (!owned()) {
                return;
            }
            setError(String(e?.message || e || "Couldn't load supported hashes."));
        } finally {
            if (owned()) {
                setLoading(false);
            }
        }
    }, [gameId]);

    useEffect(() => {
        if (!isActive) {
            return;
        }
        if (gameId == null) {
            return;
        }
        if (loading) {
            return;
        }
        if (hashesForGameId === gameId) {
            return;
        }
        if (error) {
            return;
        }
        if (needsSettings) {
            return;
        }
        void loadHashes();
    }, [isActive, gameId, hashesForGameId, loading, error, needsSettings, loadHashes]);

    const downloadPatch = useCallback(async (row: GameHashRow) => {
        if (!row.patchUrl || downloadingMd5) {
            return;
        }
        let folder: string | undefined;
        try {
            const picked = await openPathPicker({
                language,
                prompt: t(language, "Choose where to save the patch file."),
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

        setDownloadingMd5(row.md5);
        try {
            const saved = await downloadGamePatch(row.patchUrl, folder);
            showToastAfter(
                saved.ok
                    ? { title: t(language, "Patch saved"), body: saved.name ?? "" }
                    : { title: t(language, "Patch not saved"), body: t(language, patchErrorKey(saved.error)) },
                AFTER_DIALOG_TOAST_DELAY_MS
            );
        }
        catch (e) {
            logError("downloadGamePatch", e);
            showToastAfter({
                title: t(language, "Patch not saved"),
                body: t(language, patchErrorKey(null))
            }, AFTER_DIALOG_TOAST_DELAY_MS);
        }
        finally {
            setDownloadingMd5(null);
        }
    }, [downloadingMd5, language]);

    return {
        results,
        loaded: hashesForGameId !== null && hashesForGameId === gameId,
        loading,
        error,
        needsSettings,
        downloadingMd5,
        downloadPatch
    };
}

export function patchErrorKey(code: string | null | undefined): string {
    if (code === "exists") {
        return "There's already a file with that name in that folder.";
    }
    if (code === "bad_folder") {
        return "Couldn't save there. Pick another folder.";
    }
    if (code === "no_space") {
        return "Not enough free space.";
    }
    if (code === "bad_link") {
        return "That patch link doesn't look right.";
    }
    return "Couldn't download that patch.";
}

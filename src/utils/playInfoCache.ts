import { multiplayerVersionLabels, multiplayerVersionName } from "../api";
import type { ControlsOption, DolphinOption, FakeHdr, MultiplayerAdapter, PlayInfo, ShadersInfo } from "../types";

type CachedPlayInfo = { gameId: number; info: PlayInfo };

const playInfos = new Map<string, CachedPlayInfo>();

function tileKey(gameId: number, baseId: number | null | undefined): string {
    return baseId == null || baseId === gameId ? String(gameId) : `${gameId}:${baseId}`;
}

export function cachedPlayInfo(gameId: number, baseId: number | null = null): PlayInfo | null {
    return playInfos.get(tileKey(gameId, baseId))?.info ?? null;
}

export function rememberPlayInfo(gameId: number, info: PlayInfo, baseId: number | null = null) {
    playInfos.set(tileKey(gameId, baseId), { gameId, info });
}

function changeLaunched(gameId: number, change: (info: PlayInfo) => PlayInfo | null) {
    for (const [key, cached] of playInfos) {
        if ((cached.info.launchGameId ?? cached.gameId) !== gameId) {
            continue;
        }
        const next = change(cached.info);
        if (next !== null) {
            playInfos.set(key, { gameId: cached.gameId, info: next });
        }
    }
}

export function forgetPlayInfos() {
    playInfos.clear();
}

const naming = new Map<string, Promise<PlayInfo | null>>();

const versionNames = new Map<string, string>();

export async function nameVersion(gameId: number, version: string): Promise<string> {
    const known = versionNames.get(version);
    if (known !== undefined) {
        return known;
    }
    const found = await multiplayerVersionName(gameId, version);
    if (found.name) {
        versionNames.set(version, found.name);
    }
    return found.name;
}

export function fetchVersionNames(gameId: number, baseId: number | null = null): Promise<PlayInfo | null> {
    const key = tileKey(gameId, baseId);
    const held = naming.get(key);
    if (held) {
        return held;
    }
    const asked = multiplayerVersionLabels(gameId, baseId)
        .then((found) => ("launchGameId" in found || ("versions" in found && found.versions) ? found as PlayInfo : null))
        .finally(() => naming.delete(key));
    naming.set(key, asked);
    return asked;
}

export function rememberPlayAdapter(gameId: number, chosen: MultiplayerAdapter) {
    changeLaunched(gameId, (cached) => ({ ...cached, playAdapter: chosen }));
}

export function rememberControlsOption(gameId: number, key: ControlsOption, value: string) {
    changeLaunched(gameId, (cached) => ({ ...cached, [key]: value }));
}

export function rememberForAllGames(option: "edenProfileAll" | "xboxWideAll", value: string) {
    for (const [key, cached] of playInfos) {
        if (cached.info[option] !== undefined) {
            playInfos.set(key, { gameId: cached.gameId, info: { ...cached.info, [option]: value } });
        }
    }
}

export function rememberFakeHdr(gameId: number, key: DolphinOption, value: FakeHdr) {
    const field = key === "dolphinFakeHdr" ? "current" : "stream";
    changeLaunched(gameId, (cached) => (cached.fakeHdr ? { ...cached, fakeHdr: { ...cached.fakeHdr, [field]: value } } : null));
}

export function rememberSkipBootLogo(gameId: number, value: FakeHdr) {
    changeLaunched(gameId, (cached) => (cached.skipBootLogo !== undefined ? { ...cached, skipBootLogo: value } : null));
}

export function rememberShaders(gameId: number, shaders: ShadersInfo) {
    changeLaunched(gameId, (cached) => (cached.shaders ? { ...cached, shaders } : null));
}

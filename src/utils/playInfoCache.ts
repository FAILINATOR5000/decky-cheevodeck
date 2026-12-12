import { multiplayerVersionLabels, multiplayerVersionName } from "../api";
import type { ControlsOption, DolphinOption, FaceSwap, FakeHdr, MultiplayerAdapter, PlayInfo, ShadersInfo, StickDpad } from "../types";

const playInfos = new Map<number, PlayInfo>();

export function cachedPlayInfo(gameId: number): PlayInfo | null {
    return playInfos.get(gameId) ?? null;
}

export function rememberPlayInfo(gameId: number, info: PlayInfo) {
    playInfos.set(gameId, info);
}

export function forgetPlayInfos() {
    playInfos.clear();
}

const naming = new Map<number, Promise<PlayInfo | null>>();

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

export function fetchVersionNames(gameId: number): Promise<PlayInfo | null> {
    const held = naming.get(gameId);
    if (held) {
        return held;
    }
    const asked = multiplayerVersionLabels(gameId)
        .then((found) => ("versions" in found && found.versions ? found as PlayInfo : null))
        .finally(() => naming.delete(gameId));
    naming.set(gameId, asked);
    return asked;
}

export function rememberPlayAdapter(gameId: number, chosen: MultiplayerAdapter) {
    const cached = playInfos.get(gameId);
    if (cached) {
        playInfos.set(gameId, { ...cached, playAdapter: chosen });
    }
}

export function rememberControlsOption(gameId: number, key: ControlsOption, value: StickDpad | FaceSwap) {
    const cached = playInfos.get(gameId);
    if (cached) {
        playInfos.set(gameId, { ...cached, [key]: value });
    }
}

export function rememberFakeHdr(gameId: number, key: DolphinOption, value: FakeHdr) {
    const cached = playInfos.get(gameId);
    const field = key === "dolphinFakeHdr" ? "current" : "stream";
    if (cached?.fakeHdr) {
        playInfos.set(gameId, { ...cached, fakeHdr: { ...cached.fakeHdr, [field]: value } });
    }
}

export function rememberSkipBootLogo(gameId: number, value: FakeHdr) {
    const cached = playInfos.get(gameId);
    if (cached && cached.skipBootLogo !== undefined) {
        playInfos.set(gameId, { ...cached, skipBootLogo: value });
    }
}

export function rememberShaders(gameId: number, shaders: ShadersInfo) {
    const cached = playInfos.get(gameId);
    if (cached?.shaders) {
        playInfos.set(gameId, { ...cached, shaders });
    }
}

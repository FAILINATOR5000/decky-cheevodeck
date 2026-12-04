import type { ControlsOption, DolphinOption, FaceSwap, FakeHdr, MultiplayerAdapter, PlayInfo, StickDpad } from "../types";

const playInfos = new Map<number, PlayInfo>();

export function cachedPlayInfo(gameId: number): PlayInfo | null {
    return playInfos.get(gameId) ?? null;
}

export function rememberPlayInfo(gameId: number, info: PlayInfo) {
    playInfos.set(gameId, info);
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

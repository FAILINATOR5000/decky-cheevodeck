import type { MultiplayerAdapter, PlayInfo } from "../types";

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

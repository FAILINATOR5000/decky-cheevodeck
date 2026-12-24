export function isRaGame(gameId: number | null | undefined): gameId is number {
    return typeof gameId === "number" && Number.isInteger(gameId) && gameId > 0 && gameId < 2 ** 31;
}

export function isNonRaGame(gameId: number | null | undefined): boolean {
    return typeof gameId === "number" && Number.isInteger(gameId) && gameId >= -(2 ** 48 - 1) && gameId <= -(2 ** 47);
}

export function isGameId(gameId: number | null | undefined): gameId is number {
    return isRaGame(gameId) || isNonRaGame(gameId);
}

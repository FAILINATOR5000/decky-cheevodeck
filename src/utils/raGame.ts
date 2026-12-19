export function isRaGame(gameId: number | null | undefined): gameId is number {
    return typeof gameId === "number" && Number.isInteger(gameId) && gameId > 0 && gameId < 2 ** 31;
}

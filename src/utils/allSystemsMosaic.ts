import { isRaGame } from "./raGame";

export const MOSAIC_TILES = 4;

type MosaicGame = { gameId: number; imageIcon: string | null | undefined };

function seededRandom(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let mixed = Math.imul(state ^ (state >>> 15), state | 1);
        mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
        return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
}

function todaySeed(): number {
    const now = new Date();
    return now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate();
}

function pickForToday<T extends MosaicGame>(pool: T[], count: number, skip: Set<number>): T[] {
    const random = seededRandom(todaySeed());
    const order = pool.slice();
    const picked: T[] = [];
    for (let i = 0; i < order.length && picked.length < count; i++) {
        const j = i + Math.floor(random() * (order.length - i));
        const swap = order[i];
        order[i] = order[j];
        order[j] = swap;
        if (!skip.has(order[i].gameId)) {
            picked.push(order[i]);
        }
    }
    return picked;
}

export function todaysAllSystemsGames<T extends MosaicGame>(all: T[], recentIds: number[]): T[] {
    const listed = new Set(all.map((game) => game.gameId));
    const recentFour = new Set(recentIds.filter((gameId) => listed.has(gameId)).slice(0, MOSAIC_TILES));
    return pickForToday(all.filter((game) => isRaGame(game.gameId) && game.imageIcon), MOSAIC_TILES, recentFour);
}

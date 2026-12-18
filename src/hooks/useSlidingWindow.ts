import { startTransition, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { logFocusDebug } from "../api";
import { landingTargetMoved, placeCheckedLanding } from "../focusRecords";
import { currentJumpToTopToken, subscribeJumpToTop } from "../utils/jumpToTop";

const WINDOW_MAX_ROWS = 55;
const EVICT_LEAD = 20;
const OPEN_LEAD = 20;
const OPEN_TRAIL = 20;
const HEAD_LEAD = 2;
const MAX_PREFETCH = 8;

const REST_MS = 200;
const REBASE_VERIFY_MS = 500;
const SPACER_FRAMES_BEFORE_REOPEN = 3;
const FOCUS_SCROLL_GRACE_MS = 600;

const STEP_FALLBACK_ROWS = 3;

const RAMP_STEP = 4;
const SCREEN_ROWS_GUESS = 8;

const DIR_UP = 9;

type HeightCache = { heights: Map<string, number>; total: number };

const heightCaches = new Map<string, HeightCache>();
const lastWidthByWindow = new Map<string, number>();
const lastScreenRowsByWindow = new Map<string, number>();
const lastScreenPxByWindow = new Map<string, number>();

type Place = { items: readonly unknown[]; start: number; end: number; focusKey: string };
const lastPlaceByWindow = new Map<string, Place>();

function cacheFor(scope: string): HeightCache {
    let cache = heightCaches.get(scope);
    if (!cache) {
        cache = { heights: new Map(), total: 0 };
        heightCaches.set(scope, cache);
    }
    return cache;
}

function writeHeight(cache: HeightCache, key: string, px: number) {
    const previous = cache.heights.get(key);
    if (previous === px) {
        return;
    }
    cache.total += px - (previous ?? 0);
    cache.heights.set(key, px);
}

function meanHeight(cache: HeightCache): number | null {
    return cache.heights.size > 0 ? cache.total / cache.heights.size : null;
}

function sumHeights<T>(items: T[], from: number, to: number, itemKey: (item: T) => string, cache: HeightCache, estimate: number) {
    let px = 0;
    let unknown = 0;
    for (let i = from; i < to; i += 1) {
        const height = cache.heights.get(itemKey(items[i]));
        if (height === undefined) {
            px += estimate;
            unknown += 1;
        }
        else {
            px += height;
        }
    }
    return { px, unknown };
}

export function findScroller(element: HTMLElement): HTMLElement | null {
    const view = element.ownerDocument.defaultView;
    if (!view) {
        return null;
    }
    for (let node = element.parentElement; node; node = node.parentElement) {
        const overflowY = view.getComputedStyle(node).overflowY;
        if (overflowY === "auto" || overflowY === "scroll") {
            return node;
        }
    }
    return null;
}

type PanelWindow = Window & typeof globalThis;

export interface SlidingWindowOptions<T> {
    items: T[];
    itemKey: (item: T) => string;
    focusKeyFor: (item: T) => string;
    windowId: string;
    heightScope: string;
    dynamicLoading: boolean;
    initialRows: number;
    rowStep: number;
    prefetchDistance: number;
    sentinelRootMarginPx: number;
    resetKey: string;
    fullSteps?: boolean;
    openFirst?: string;
    debugLabel?: string;
}

type DirectionHandler = (evt: { detail?: { button?: number } }) => boolean | void;

export interface SlidingWindow<T> {
    mountedItems: T[];
    start: number;
    topSpacerPx: number;
    bottomSpacerPx: number;
    holderRef: MutableRefObject<HTMLDivElement | null>;
    upMarkerRef: MutableRefObject<HTMLDivElement | null>;
    downMarkerRef: MutableRefObject<HTMLDivElement | null>;
    onItemFocus: (absoluteIndex: number) => void;
    guardTopRow: (absoluteIndex: number) => DirectionHandler | undefined;
    openAt: (focusKey: string, options?: { fillAbove?: boolean }) => void;
}

type WindowState<T> = {
    items: T[];
    resetKey: string;
    jumpToken: number;
    scope: string;
    start: number;
    end: number;
    residual: number;
    belowResidual: number;
    estimate: number;
    estimateProvisional: boolean;
    epoch: number;
    pendingOpen: string | null;
    pendingOpenFills: boolean;
    openTarget: string | null;
    rebase: number;
    upBlocked: boolean;
    stepApplied: number;
    movedTarget: MovedTarget | null;
    shown: number | null;
    shownFrom: number | null;
};

type Geometry = {
    holderTop: number;
    firstRowTop: number;
    downTop: number;
    rowTops: number[];
    start: number;
    end: number;
    bottomSpacerPx: number;
};

type MovedTarget = { seq: number; from: string; to: string };
type Anchor = { key: string; top: number };
type RowRecord = { top: number; index: number };

function keptItsPlace(rows: Map<string, { index: number }>, indexByKey: Map<string, number>, was: number, now: number) {
    const crossed: number[] = [];
    for (const [key, record] of rows) {
        const current = indexByKey.get(key);
        if (current === undefined || record.index === was) {
            continue;
        }
        if ((record.index < was) !== (current < now)) {
            crossed.push(Math.abs(current - record.index));
        }
    }
    if (crossed.length === 0) {
        return true;
    }
    crossed.sort((a, b) => a - b);
    return crossed[crossed.length >> 1] > Math.abs(now - was);
}

export function useSlidingWindow<T>(options: SlidingWindowOptions<T>): SlidingWindow<T> {
    const {
        items,
        itemKey,
        focusKeyFor,
        windowId,
        heightScope,
        dynamicLoading,
        initialRows,
        rowStep,
        prefetchDistance,
        sentinelRootMarginPx,
        resetKey,
        fullSteps,
        openFirst,
        debugLabel
    } = options;

    const holderRef = useRef<HTMLDivElement | null>(null);
    const upMarkerRef = useRef<HTMLDivElement | null>(null);
    const downMarkerRef = useRef<HTMLDivElement | null>(null);

    const [width, setWidth] = useState(() => lastWidthByWindow.get(windowId) ?? 0);
    const scope = `${heightScope}|${width}`;

    const count = items.length;
    const prefetch = Math.max(1, Math.min(prefetchDistance, MAX_PREFETCH));
    const openRows = dynamicLoading ? Math.max(1, Math.min(initialRows, WINDOW_MAX_ROWS)) : WINDOW_MAX_ROWS;

    const [, setJumpSignal] = useState(0);
    useEffect(function watchForJumpToTop() {
        return subscribeJumpToTop(setJumpSignal);
    }, []);

    const focusKeyRef = useRef<string | null>(null);
    const lastFocusAtRef = useRef(0);

    const [placeBefore] = useState(() => {
        const place = lastPlaceByWindow.get(windowId);
        const landing = placeCheckedLanding();
        return place && landing ? { ...place, landingSeq: landing.seq } : null;
    });

    function placeOf(focusKey: string): MovedTarget | null {
        const landing = placeCheckedLanding();
        if (!placeBefore || landing?.seq !== placeBefore.landingSeq || landing.focusKey !== focusKey) {
            return null;
        }
        const oldItems = placeBefore.items as T[];
        const oldEnd = Math.min(placeBefore.end, oldItems.length);
        let was = -1;
        for (let i = placeBefore.start; i < oldEnd; i += 1) {
            if (itemKey(oldItems[i]) === placeBefore.focusKey && focusKeyFor(oldItems[i]) === focusKey) {
                was = i;
                break;
            }
        }
        if (was < 0) {
            return null;
        }
        const newIndex = new Map<string, number>();
        for (let i = 0; i < items.length; i += 1) {
            newIndex.set(itemKey(items[i]), i);
        }
        const now = newIndex.get(placeBefore.focusKey);
        if (now === undefined) {
            return null;
        }
        const around = new Map<string, { index: number }>();
        for (let i = placeBefore.start; i < oldEnd; i += 1) {
            around.set(itemKey(oldItems[i]), { index: i });
        }
        if (keptItsPlace(around, newIndex, was, now)) {
            return null;
        }
        let spot: number | null = null;
        for (let i = was - 1; i >= placeBefore.start && spot === null; i -= 1) {
            const current = newIndex.get(itemKey(oldItems[i]));
            if (current !== undefined && keptItsPlace(around, newIndex, i, current)) {
                spot = current + (was - i);
            }
        }
        for (let i = was + 1; i < oldEnd && spot === null; i += 1) {
            const current = newIndex.get(itemKey(oldItems[i]));
            if (current !== undefined && keptItsPlace(around, newIndex, i, current)) {
                spot = current;
            }
        }
        if (spot === null) {
            return null;
        }
        const family = focusKey.slice(0, focusKey.lastIndexOf(":") + 1);
        const base = Math.min(spot, items.length - 1);
        for (let d = 0; d < items.length; d += 1) {
            for (const i of [base + d, base - d]) {
                if (i >= 0 && i < items.length && i !== now && focusKeyFor(items[i]).startsWith(family)) {
                    return { seq: placeBefore.landingSeq, from: focusKey, to: focusKeyFor(items[i]) };
                }
            }
        }
        return null;
    }

    function rampEnd(start: number, end: number, target: number): number | null {
        if (!dynamicLoading || fullSteps) {
            return null;
        }
        const cache = cacheFor(scope);
        const estimate = meanHeight(cache);
        const screenPx = lastScreenPxByWindow.get(windowId);
        if (!estimate || !screenPx) {
            const screen = lastScreenRowsByWindow.get(windowId) ?? SCREEN_ROWS_GUESS;
            const head = target < 0 ? start + screen : Math.max(start + screen, target + 1 + Math.ceil(screen / 2));
            return head < end ? head : null;
        }
        const stop = Math.min(end, items.length);
        const rowsToFill = (from: number, px: number) => {
            let filled = 0;
            let i = from;
            while (i < stop && filled < px) {
                filled += cache.heights.get(itemKey(items[i])) ?? estimate;
                i += 1;
            }
            return Math.max(1, i - from);
        };
        const head = target < 0
            ? start + rowsToFill(start, screenPx)
            : Math.max(start + rowsToFill(start, screenPx), target + 1 + rowsToFill(target + 1, screenPx / 2));
        return head < end ? head : null;
    }

    function rampStart(start: number, target: number, from: WindowState<T>, fill: boolean): number | null {
        if (!dynamicLoading || fullSteps) {
            return null;
        }
        let head = target - HEAD_LEAD;
        if (fill) {
            const screenPx = lastScreenPxByWindow.get(windowId);
            if (!screenPx) {
                return null;
            }
            const cache = cacheFor(scope);
            let px = 0;
            head = target;
            while (head > start && px < screenPx) {
                head -= 1;
                px += cache.heights.get(itemKey(items[head])) ?? from.estimate;
            }
        }
        if (head <= start || from.estimateProvisional) {
            return null;
        }
        return sumHeights(items, start, head, itemKey, cacheFor(scope), from.estimate).unknown === 0 ? head : null;
    }

    const [state, setState] = useState<WindowState<T>>(() => {
        const mean = meanHeight(cacheFor(scope));
        const end = Math.min(count, openRows);
        const first = openFirst && items.some((item) => focusKeyFor(item) === openFirst) ? openFirst : null;
        const moved = first ? placeOf(first) : null;
        return {
            items,
            resetKey,
            jumpToken: currentJumpToTopToken(),
            scope,
            start: 0,
            end,
            residual: 0,
            belowResidual: 0,
            estimate: mean ?? 0,
            estimateProvisional: mean === null,
            epoch: 0,
            pendingOpen: moved?.to ?? first,
            pendingOpenFills: false,
            openTarget: null,
            rebase: 0,
            upBlocked: false,
            stepApplied: 0,
            movedTarget: moved,
            shown: rampEnd(0, end, -1),
            shownFrom: null
        };
    });

    function collapsed(from: WindowState<T>, n: number): WindowState<T> {
        const end = Math.min(n, openRows);
        return { ...from, start: 0, end, residual: 0, belowResidual: 0, epoch: from.epoch + 1, upBlocked: false, openTarget: null, shown: null, shownFrom: null };
    }

    function rekeyed(from: WindowState<T>, nextItems: T[]): WindowState<T> {
        const n = nextItems.length;
        if (n === 0) {
            return { ...from, items: nextItems, start: 0, end: 0, shown: null, shownFrom: null };
        }
        const oldItems = from.items;
        const newIndex = new Map<string, number>();
        for (let i = 0; i < n; i += 1) {
            newIndex.set(itemKey(nextItems[i]), i);
        }
        let anchorOld = Math.min(from.start, Math.max(0, oldItems.length - 1));
        let skip = -1;
        let focusMounted = false;
        const focusKey = focusKeyRef.current;
        for (let i = from.start; focusKey !== null && i < from.end && i < oldItems.length; i += 1) {
            if (itemKey(oldItems[i]) === focusKey) {
                anchorOld = i;
                focusMounted = true;
                break;
            }
        }
        const focusNow = focusKey === null ? undefined : newIndex.get(focusKey);
        if (focusMounted && focusNow !== undefined) {
            const around = new Map<string, { index: number }>();
            for (let i = from.start; i < from.end && i < oldItems.length; i += 1) {
                around.set(itemKey(oldItems[i]), { index: i });
            }
            if (!keptItsPlace(around, newIndex, anchorOld, focusNow)) {
                skip = anchorOld;
            }
        }
        const shift = survivorShift(oldItems, anchorOld, newIndex, skip);
        const length = Math.max(1, from.end - from.start);
        let start = from.start === 0 ? 0 : Math.max(0, Math.min(from.start + shift, n - 1));
        let end = Math.min(n, start + length);
        if (end - start < length) {
            start = Math.max(0, end - length);
        }
        if (from.start === 0 && focusMounted && focusNow !== undefined && skip === -1 && shift > 0) {
            end = Math.min(n, end + shift);
        }
        const shown = from.shown === null ? null : Math.min(end, start + (from.shown - from.start));
        return { ...from, items: nextItems, start, end, shown: shown !== null && shown < end ? shown : null, shownFrom: null };
    }

    function survivorShift(oldItems: T[], anchorOld: number, newIndex: Map<string, number>, skip: number) {
        for (let d = 0; anchorOld - d >= 0 || anchorOld + d < oldItems.length; d += 1) {
            for (const i of [anchorOld + d, anchorOld - d]) {
                if (i < 0 || i >= oldItems.length || i === skip) {
                    continue;
                }
                const found = newIndex.get(itemKey(oldItems[i]));
                if (found !== undefined) {
                    return found - i;
                }
            }
        }
        return 0;
    }

    function openedAround(from: WindowState<T>, requested: string): WindowState<T> | null {
        const moved = placeOf(requested);
        const focusKey = moved?.to ?? requested;
        const index = items.findIndex((item) => focusKeyFor(item) === focusKey);
        if (index < 0) {
            return null;
        }
        const mean = meanHeight(cacheFor(scope));
        const base: WindowState<T> = {
            ...from,
            pendingOpen: null,
            pendingOpenFills: false,
            openTarget: itemKey(items[index]),
            movedTarget: moved ?? from.movedTarget,
            residual: 0,
            belowResidual: 0,
            epoch: from.epoch + 1,
            upBlocked: false,
            estimate: mean ?? from.estimate,
            estimateProvisional: mean === null
        };
        if (index < WINDOW_MAX_ROWS - OPEN_TRAIL) {
            const end = Math.min(count, Math.max(openRows, index + OPEN_TRAIL));
            const shownFrom = rampStart(0, index, base, from.pendingOpenFills);
            return { ...base, start: 0, end, shown: rampEnd(shownFrom ?? 0, end, index), shownFrom };
        }
        const start = Math.max(0, index - OPEN_LEAD);
        const end = Math.min(count, index + OPEN_TRAIL);
        const shownFrom = rampStart(start, index, base, from.pendingOpenFills);
        return { ...base, start, end, shown: rampEnd(shownFrom ?? start, end, index), shownFrom };
    }

    let next = state;
    const jumpToken = currentJumpToTopToken();
    if (next.resetKey !== resetKey) {
        next = { ...collapsed(next, count), resetKey, items };
    }
    if (next.jumpToken !== jumpToken) {
        next = next.start > 0 || next.shownFrom !== null
            ? { ...collapsed(next, count), jumpToken }
            : { ...next, jumpToken };
    }
    if (next.items !== items && !(next.items.length === 0 && items.length === 0)) {
        next = rekeyed(next, items);
    }
    if (next.scope !== scope) {
        const fresh = meanHeight(cacheFor(scope));
        const carried = meanHeight(cacheFor(next.scope));
        next = {
            ...next,
            scope,
            estimate: fresh ?? carried ?? next.estimate,
            estimateProvisional: fresh === null && carried === null,
            shownFrom: null
        };
    }
    if (next.pendingOpen !== null) {
        next = openedAround(next, next.pendingOpen) ?? next;
    }
    if (next !== state) {
        setState(next);
    }

    const cache = cacheFor(scope);
    const shownStart = next.shownFrom ?? next.start;
    const shownEnd = next.shown ?? next.end;
    const above = sumHeights(items, 0, shownStart, itemKey, cache, next.estimate);
    const belowPx = sumHeights(items, shownEnd, count, itemKey, cache, next.estimate).px;
    const topSpacerPx = Math.max(0, above.px + next.residual);
    const bottomSpacerPx = shownEnd >= count ? 0 : Math.max(0, belowPx + next.belowResidual);
    const unknownAbove = above.unknown;

    const mountedItems = useMemo(
        () => items.slice(shownStart, shownEnd),
        [items, shownStart, shownEnd]
    );

    const indexByKey = useMemo(() => {
        const map = new Map<string, number>();
        items.forEach((item, i) => map.set(itemKey(item), i));
        return map;
    }, [items]);

    const live = { state: next, count, indexByKey, topSpacerPx, aboveSumPx: above.px, unknownAbove, scope, prefetch, rowStep, openRows, fullSteps };
    const liveRef = useRef(live);
    if (!fullSteps) {
        liveRef.current = live;
    }
    useLayoutEffect(function publishCommitted() {
        liveRef.current = live;
    });

    useLayoutEffect(function rememberPlace() {
        if (focusKeyRef.current !== null) {
            lastPlaceByWindow.set(windowId, { items: next.items, start: next.start, end: next.end, focusKey: focusKeyRef.current });
        }
    });

    useLayoutEffect(function reportMovedTarget() {
        const moved = next.movedTarget;
        if (moved) {
            landingTargetMoved(moved.seq, moved.from, moved.to);
        }
    }, [next.movedTarget]);

    const rampFrameRef = useRef<{ view: Window; id: number } | null>(null);
    useEffect(function rampIn() {
        const view = holderRef.current?.ownerDocument.defaultView;
        if ((next.shown === null && next.shownFrom === null) || !view || rampFrameRef.current !== null) {
            return;
        }
        rampFrameRef.current = {
            view,
            id: view.requestAnimationFrame(function showMoreRows() {
                rampFrameRef.current = null;
                setState(function rampStep(from) {
                    if (from.shownFrom !== null) {
                        const shownFrom = from.shownFrom - RAMP_STEP;
                        return { ...from, shownFrom: shownFrom > from.start ? shownFrom : null };
                    }
                    if (from.shown === null) {
                        return from;
                    }
                    const shown = from.shown + RAMP_STEP;
                    return { ...from, shown: shown < from.end ? shown : null };
                });
            })
        };
    });
    useEffect(function stopRamp() {
        return () => {
            const frame = rampFrameRef.current;
            if (frame) {
                frame.view.cancelAnimationFrame(frame.id);
            }
        };
    }, []);

    const geometryRef = useRef<Geometry | null>(null);
    const scrollerRef = useRef<HTMLElement | null>(null);
    const viewportRef = useRef<{ lo: number; hi: number } | null>(null);
    const screenRowsRef = useRef(SCREEN_ROWS_GUESS);

    function clampedStep() {
        const current = liveRef.current;
        if (current.fullSteps) {
            return Math.max(1, current.rowStep);
        }
        return Math.max(1, Math.min(
            current.rowStep,
            EVICT_LEAD - current.prefetch - 1,
            WINDOW_MAX_ROWS - 2 * EVICT_LEAD - screenRowsRef.current
        ));
    }

    function maxRows() {
        const current = liveRef.current;
        if (!current.fullSteps) {
            return WINDOW_MAX_ROWS;
        }
        return Math.max(WINDOW_MAX_ROWS, 2 * EVICT_LEAD + screenRowsRef.current + current.rowStep);
    }

    function keepSpan(current: WindowState<T>): { lo: number; hi: number } {
        const lookup = liveRef.current.indexByKey;
        if (current.openTarget !== null) {
            const target = lookup.get(current.openTarget);
            if (target !== undefined) {
                return { lo: target, hi: target };
            }
        }
        const focusIndex = focusKeyRef.current !== null ? lookup.get(focusKeyRef.current) : undefined;
        const view = viewportRef.current;
        if (focusIndex === undefined) {
            return view ?? { lo: current.start, hi: Math.max(current.start, current.end - 1) };
        }
        if (!view) {
            return { lo: focusIndex, hi: focusIndex };
        }
        if (focusIndex >= view.lo - EVICT_LEAD && focusIndex <= view.hi + EVICT_LEAD) {
            return { lo: Math.min(view.lo, focusIndex), hi: Math.max(view.hi, focusIndex) };
        }
        return view;
    }

    const growthPendingRef = useRef(false);
    useEffect(function clearGrowthPending() {
        growthPendingRef.current = false;
    }, [next.start, next.end]);

    const stepCountRef = useRef(0);
    const waitingStepRef = useRef<(() => void) | null>(null);
    function requestStep(update: (from: WindowState<T>) => WindowState<T>) {
        if (!liveRef.current.fullSteps) {
            setState(update);
            return;
        }
        stepCountRef.current += 1;
        const step = stepCountRef.current;
        let superseded = false;
        startTransition(() => setState(function queuedStep(from) {
            if (superseded || from.stepApplied >= step) {
                return from;
            }
            const to = update(from);
            return to === from ? from : { ...to, stepApplied: step };
        }));
        waitingStepRef.current = function commitInPress() {
            superseded = true;
            let decided: Pick<WindowState<T>, "start" | "end" | "upBlocked"> | null = null;
            setState(function stepInPress(from) {
                if (from.stepApplied >= step) {
                    return from;
                }
                if (decided === null) {
                    const to = update(from);
                    if (to === from) {
                        return from;
                    }
                    decided = { start: to.start, end: to.end, upBlocked: to.upBlocked };
                }
                return { ...from, ...decided, stepApplied: step };
            });
        };
    }

    function commitWaitingStep() {
        const commit = waitingStepRef.current;
        if (!commit || liveRef.current.state.stepApplied >= stepCountRef.current) {
            return;
        }
        waitingStepRef.current = null;
        commit();
    }

    function growDown() {
        const current = liveRef.current.state;
        if (growthPendingRef.current || current.end >= current.items.length) {
            return;
        }
        growthPendingRef.current = true;
        requestStep(function extendEnd(from) {
            const n = from.items.length;
            const keep = keepSpan(from);
            const cap = maxRows();
            let end = Math.min(n, from.end + clampedStep());
            let start = from.start;
            if (end - start > cap) {
                start = Math.max(start, Math.min(end - cap, keep.lo - EVICT_LEAD));
            }
            if (end - start > cap) {
                end = start + cap;
            }
            if (end <= from.end) {
                growthPendingRef.current = false;
                return from;
            }
            return { ...from, start, end, shown: null, shownFrom: null };
        });
    }

    function growUp() {
        const current = liveRef.current.state;
        if (growthPendingRef.current || current.start <= 0 || current.upBlocked) {
            return;
        }
        growthPendingRef.current = true;
        requestStep(function extendStart(from) {
            const keep = keepSpan(from);
            const cap = maxRows();
            let start = Math.max(0, from.start - clampedStep());
            let end = from.end;
            if (end - start > cap) {
                end = Math.min(end, Math.max(start + cap, keep.hi + 1 + EVICT_LEAD));
            }
            if (end - start > cap) {
                start = end - cap;
            }
            if (start >= from.start) {
                growthPendingRef.current = false;
                return from;
            }
            const needed = sumHeights(from.items, 0, start, itemKey, cacheFor(from.scope), from.estimate).px + from.residual;
            if (needed < 0) {
                growthPendingRef.current = false;
                return { ...from, upBlocked: true };
            }
            return { ...from, start, end, shown: null, shownFrom: null };
        });
    }

    function showRowsAbove() {
        setState(function rowsAboveShown(from) {
            return from.shownFrom === null ? from : { ...from, shownFrom: null };
        });
    }

    function onItemFocus(absoluteIndex: number) {
        const current = liveRef.current.state;
        const item = current.items[absoluteIndex];
        if (item === undefined) {
            return;
        }
        focusKeyRef.current = itemKey(item);
        lastFocusAtRef.current = Date.now();
        const arriving = current.openTarget !== null && current.openTarget === focusKeyRef.current;
        if (current.openTarget !== null) {
            setState(function landed(from) {
                return from.openTarget === null ? from : { ...from, openTarget: null };
            });
        }
        if (!arriving && current.shown !== null && absoluteIndex >= current.shown - 1 - STEP_FALLBACK_ROWS) {
            setState(function showAllRows(from) {
                return from.shown === null ? from : { ...from, shown: null };
            });
        }
        if (!arriving && current.shownFrom !== null && absoluteIndex <= current.shownFrom + STEP_FALLBACK_ROWS) {
            showRowsAbove();
        }
        if (absoluteIndex >= current.end - liveRef.current.prefetch) {
            growDown();
        }
        if (current.start > 0 && absoluteIndex <= current.start + liveRef.current.prefetch) {
            growUp();
        }
        if (absoluteIndex >= current.end - 1 - STEP_FALLBACK_ROWS || (current.start > 0 && absoluteIndex <= current.start + STEP_FALLBACK_ROWS)) {
            commitWaitingStep();
        }
    }

    const restTimerRef = useRef<number | null>(null);
    function needsRebase() {
        return needsTopRebase() || Math.abs(liveRef.current.state.belowResidual) > 0.5;
    }
    function needsTopRebase() {
        const current = liveRef.current;
        if (current.state.upBlocked) {
            return true;
        }
        if ((current.state.shownFrom ?? current.state.start) === 0) {
            return Math.abs(current.state.residual) > 0.5;
        }
        if (current.unknownAbove === 0) {
            return false;
        }
        const mean = meanHeight(cacheFor(current.scope));
        return mean !== null && Math.abs(mean - current.state.estimate) > 0.5;
    }
    function armRestCheck(fromScroll = false) {
        const scroller = scrollerRef.current;
        const view = scroller?.ownerDocument.defaultView;
        if (!scroller || !view) {
            return;
        }
        if (restTimerRef.current !== null) {
            if (!fromScroll) {
                return;
            }
            view.clearTimeout(restTimerRef.current);
        }
        restTimerRef.current = view.setTimeout(function atRest() {
            restTimerRef.current = null;
            if (!needsRebase()) {
                return;
            }
            setState(function askForRebase(from) {
                return { ...from, rebase: from.rebase + 1 };
            });
        }, REST_MS);
    }

    const guardRef = useRef<DirectionHandler>(() => false);
    guardRef.current = function guardUp(evt) {
        if (evt?.detail?.button !== DIR_UP) {
            return false;
        }
        const current = liveRef.current;
        if (current.state.shownFrom !== null) {
            showRowsAbove();
            return;
        }
        if (current.state.start > 0) {
            growUp();
            commitWaitingStep();
            armRestCheck();
            return;
        }
        if (current.topSpacerPx > 0.5) {
            armRestCheck();
            return;
        }
        return false;
    };
    const stableGuardRef = useRef<DirectionHandler>((evt) => guardRef.current(evt));

    function guardTopRow(absoluteIndex: number) {
        if (absoluteIndex !== shownStart) {
            return undefined;
        }
        return shownStart > 0 || topSpacerPx > 0.5 ? stableGuardRef.current : undefined;
    }

    function openAt(focusKey: string, options?: { fillAbove?: boolean }) {
        setState(function requestOpen(from) {
            return { ...from, pendingOpen: focusKey, pendingOpenFills: options?.fillAbove === true };
        });
    }

    const anchorsRef = useRef<{ epoch: number; start: number; windowStart: number; rows: Map<string, RowRecord> } | null>(null);
    const rebaseSeenRef = useRef(next.rebase);
    const pendingShiftRef = useRef<{ delta: number; from: number } | null>(null);
    const rebaseAppliedRef = useRef<number | null>(null);
    const measuredHolderRef = useRef<HTMLDivElement | null>(null);
    const sizelessRef = useRef(false);
    const lastRangeRef = useRef<{ epoch: number; items: T[]; end: number; scope: string } | null>(null);
    const [measureEpoch, setMeasureEpoch] = useState(0);

    function measureAndAnchor() {
        const holder = holderRef.current;
        const up = upMarkerRef.current;
        const down = downMarkerRef.current;
        if (!holder || !up || !down) {
            return;
        }
        if (!scrollerRef.current || !scrollerRef.current.isConnected) {
            scrollerRef.current = findScroller(holder);
        }
        const scroller = scrollerRef.current;
        if (!scroller) {
            return;
        }

        const measuredWidth = Math.round(holder.clientWidth);
        if (measuredWidth === 0) {
            anchorsRef.current = null;
            geometryRef.current = null;
            sizelessRef.current = true;
            return;
        }
        if (measuredWidth !== width) {
            lastWidthByWindow.set(windowId, measuredWidth);
            setWidth(measuredWidth);
        }

        const origin = scroller.getBoundingClientRect().top - scroller.scrollTop;
        const rows: Element[] = [];
        for (let node = up.nextElementSibling; node && node !== down; node = node.nextElementSibling) {
            rows.push(node);
        }
        const rowTops = rows.map((row) => row.getBoundingClientRect().top - origin);
        const downTop = down.getBoundingClientRect().top - origin;
        const measured = rows.length === mountedItems.length;

        const measuredCache = cacheFor(`${heightScope}|${measuredWidth}`);

        let grownBelow = 0;
        const lastRange = lastRangeRef.current;
        lastRangeRef.current = { epoch: next.epoch, items, end: shownEnd, scope };
        const comparable = measured && measuredCache === cache && !next.estimateProvisional
            && lastRange !== null && lastRange.epoch === next.epoch && lastRange.items === items;
        if (comparable) {
            for (let i = Math.max(lastRange.end, shownStart); i < shownEnd; i += 1) {
                const r = i - shownStart;
                const bottom = r + 1 < rows.length ? rowTops[r + 1] : downTop;
                grownBelow += bottom - rowTops[r] - (cache.heights.get(itemKey(items[i])) ?? next.estimate);
            }
        }

        if (measured) {
            for (let i = 0; i < rows.length; i += 1) {
                const bottom = i + 1 < rows.length ? rowTops[i + 1] : downTop;
                writeHeight(measuredCache, itemKey(mountedItems[i]), bottom - rowTops[i]);
            }
        }
        const mean = meanHeight(measuredCache);
        if (mean) {
            screenRowsRef.current = Math.ceil(scroller.clientHeight / mean);
            lastScreenRowsByWindow.set(windowId, screenRowsRef.current);
            lastScreenPxByWindow.set(windowId, scroller.clientHeight);
        }

        geometryRef.current = {
            holderTop: holder.getBoundingClientRect().top - origin,
            firstRowTop: rows.length ? rowTops[0] : downTop,
            downTop,
            rowTops,
            start: shownStart,
            end: shownEnd,
            bottomSpacerPx
        };

        const pending = pendingShiftRef.current;
        if (pending !== null) {
            pendingShiftRef.current = null;
            const shift = pending.delta;
            const expected = pending.from + shift;
            scroller.scrollTop = expected;
            const anchors = anchorsRef.current;
            if (anchors) {
                for (const record of anchors.rows.values()) {
                    record.top += shift;
                }
            }
            verifyScrollHeld(scroller, expected, shift);
            rebaseAppliedRef.current = shift;
        }

        let correction: Partial<WindowState<T>> | null = null;
        let anchorOffset = 0;
        let recordAnchors = measured && rows.length > 0;

        if (rebaseSeenRef.current !== next.rebase) {
            rebaseSeenRef.current = next.rebase;
            const estimate = meanHeight(cacheFor(scope)) ?? next.estimate;
            if (!needsTopRebase()) {
                correction = unknownAbove === 0 ? { belowResidual: 0, estimate, estimateProvisional: false } : { belowResidual: 0 };
            }
            else {
                const target = shownStart === 0
                    ? 0
                    : Math.max(0, sumHeights(items, 0, shownStart, itemKey, cacheFor(scope), estimate).px);
                const delta = target - topSpacerPx;
                if (Math.abs(delta) > 0.5) {
                    pendingShiftRef.current = { delta, from: scroller.scrollTop };
                }
                correction = { residual: 0, belowResidual: 0, estimate, estimateProvisional: false, upBlocked: false };
            }
        }
        else if (next.estimateProvisional && mean !== null) {
            correction = { estimate: mean, estimateProvisional: false };
            recordAnchors = false;
        }
        else {
            const anchors = anchorsRef.current;
            if (anchors && anchors.epoch === next.epoch && (next.start > 0 || anchors.windowStart > 0) && measured) {
                const topByKey = new Map<string, number>();
                for (let i = 0; i < rows.length; i += 1) {
                    topByKey.set(itemKey(mountedItems[i]), rowTops[i]);
                }
                let first: Anchor | null = null;
                for (const [key, record] of anchors.rows) {
                    if (topByKey.has(key) && indexByKey.has(key)) {
                        first = { key, top: record.top };
                        break;
                    }
                }
                const focusKey = focusKeyRef.current;
                const focusRecord = focusKey === null ? undefined : anchors.rows.get(focusKey);
                const focusNow = focusKey === null ? undefined : indexByKey.get(focusKey);
                const focusStays = focusRecord !== undefined && focusNow !== undefined && topByKey.has(focusKey!)
                    && keptItsPlace(anchors.rows, indexByKey, focusRecord.index, focusNow);
                const anchor = focusStays ? { key: focusKey!, top: focusRecord!.top } : first;
                const moved = anchor ? topByKey.get(anchor.key)! - anchor.top : 0;
                if (Math.abs(moved) > 0.5) {
                    const wanted = next.residual - moved;
                    const residual = Math.max(wanted, -above.px);
                    anchorOffset = above.px + residual - topSpacerPx;
                    correction = residual === wanted ? { residual } : { residual, upBlocked: true };
                }
            }
            else if (anchors && anchors.epoch === next.epoch && measured) {
                const focusKey = focusKeyRef.current;
                const focusRecord = focusKey === null ? undefined : anchors.rows.get(focusKey);
                const focusNow = focusKey === null ? undefined : indexByKey.get(focusKey);
                const mountedAt = focusKey === null ? -1 : mountedItems.findIndex((item) => itemKey(item) === focusKey);
                if (focusRecord !== undefined && focusNow !== undefined && mountedAt >= 0
                    && holder.contains(holder.ownerDocument.activeElement)
                    && keptItsPlace(anchors.rows, indexByKey, focusRecord.index, focusNow)) {
                    const moved = rowTops[mountedAt] - focusRecord.top;
                    if (Math.abs(moved) > 0.5) {
                        const expected = Math.max(0, scroller.scrollTop + moved);
                        scroller.scrollTop = expected;
                        verifyScrollHeld(scroller, expected, moved);
                    }
                }
            }
        }

        if (Math.abs(grownBelow) > 0.5) {
            const wanted = (correction?.belowResidual ?? next.belowResidual) - grownBelow;
            correction = { ...correction, belowResidual: Math.max(wanted, -belowPx) };
        }

        if (recordAnchors) {
            const recorded = new Map<string, RowRecord>();
            for (let i = 0; i < rows.length; i += 1) {
                recorded.set(itemKey(mountedItems[i]), { top: rowTops[i] + anchorOffset, index: shownStart + i });
            }
            anchorsRef.current = { epoch: next.epoch, start: shownStart, windowStart: next.start, rows: recorded };
        }
        else {
            anchorsRef.current = null;
        }

        if (correction) {
            const change = correction;
            setState(function applyCorrection(from) {
                return { ...from, ...change };
            });
        }

        if (needsRebase()) {
            armRestCheck();
        }
    }

    function canWaitForPaint(firstSight: boolean) {
        if (pendingShiftRef.current !== null || rebaseSeenRef.current !== next.rebase) {
            return false;
        }
        const anchors = anchorsRef.current;
        const last = lastRangeRef.current;
        const unmeasured = firstSight || (last === null && anchors === null);
        if (shownStart !== 0) {
            return unmeasured && unknownAbove === 0 && next.residual === 0 && !next.estimateProvisional;
        }
        if (unmeasured) {
            return true;
        }
        return (anchors === null || anchors.start === 0) && last !== null && last.items === items
            && last.epoch === next.epoch && last.scope === scope && !next.estimateProvisional;
    }

    const measureNowRef = useRef(measureAndAnchor);
    const afterPaintRef = useRef<{ view: Window; frame: number | null; timer: number | null } | null>(null);
    function measureAfterPaint(view: Window) {
        if (afterPaintRef.current !== null) {
            return;
        }
        const waiting: { view: Window; frame: number | null; timer: number | null } = { view, frame: null, timer: null };
        afterPaintRef.current = waiting;
        waiting.frame = view.requestAnimationFrame(function afterThisFrame() {
            waiting.frame = null;
            waiting.timer = view.setTimeout(function measureAfterThePaint() {
                afterPaintRef.current = null;
                const holder = holderRef.current;
                if (!holder || !holder.isConnected) {
                    return;
                }
                const hadScroller = scrollerRef.current !== null && scrollerRef.current.isConnected;
                measureNowRef.current();
                if (!hadScroller && scrollerRef.current) {
                    setMeasureEpoch((epoch) => epoch + 1);
                }
            }, 0);
        });
    }
    function cancelMeasureAfterPaint() {
        const waiting = afterPaintRef.current;
        if (!waiting) {
            return;
        }
        afterPaintRef.current = null;
        if (waiting.frame !== null) {
            waiting.view.cancelAnimationFrame(waiting.frame);
        }
        if (waiting.timer !== null) {
            waiting.view.clearTimeout(waiting.timer);
        }
    }
    useEffect(function dropWaitingMeasure() {
        return cancelMeasureAfterPaint;
    }, []);

    useLayoutEffect(function measureOrWait() {
        measureNowRef.current = measureAndAnchor;
        const holder = holderRef.current;
        if (!holder) {
            return;
        }
        const firstSight = holder !== measuredHolderRef.current;
        measuredHolderRef.current = holder;
        const view = holder.ownerDocument.defaultView;
        if (view && canWaitForPaint(firstSight)) {
            if (firstSight) {
                anchorsRef.current = null;
            }
            measureAfterPaint(view);
            return;
        }
        cancelMeasureAfterPaint();
        measureAndAnchor();
    });

    function verifyScrollHeld(scroller: HTMLElement, expected: number, shift: number) {
        const view = scroller.ownerDocument.defaultView;
        if (!view || Math.abs(shift) < 1) {
            return;
        }
        const until = Date.now() + REBASE_VERIFY_MS;
        const check = () => {
            if (Math.abs(scroller.scrollTop - (expected - shift)) < 1) {
                scroller.scrollTop = expected;
            }
            else if (Math.abs(scroller.scrollTop - expected) >= 1) {
                return;
            }
            if (Date.now() < until) {
                view.requestAnimationFrame(check);
            }
        };
        view.requestAnimationFrame(check);
    }

    const hasRows = count > 0;

    useEffect(function watchWidth() {
        const holder = holderRef.current;
        const view = holder?.ownerDocument.defaultView as PanelWindow | null | undefined;
        if (!holder || !view) {
            return;
        }
        const observer = new view.ResizeObserver(() => {
            const measured = Math.round(holder.clientWidth);
            if (measured > 0) {
                lastWidthByWindow.set(windowId, measured);
                setWidth(measured);
                if (sizelessRef.current) {
                    sizelessRef.current = false;
                    setMeasureEpoch((epoch) => epoch + 1);
                }
            }
        });
        observer.observe(holder);
        return () => {
            observer.disconnect();
        };
    }, [windowId, hasRows]);

    useEffect(function watchViewport() {
        const scroller = scrollerRef.current;
        const view = scroller?.ownerDocument.defaultView;
        if (!scroller || !view) {
            return;
        }
        let frame: number | null = null;
        let framesInSpacer = 0;
        const onFrame = () => {
            frame = null;
            const geometry = geometryRef.current;
            if (!geometry) {
                return;
            }
            const top = scroller.scrollTop;
            const bottom = top + scroller.clientHeight;
            viewportRef.current = visibleRange(geometry, top, bottom);
            const topSeen = geometry.start > 0
                ? overlap(top, bottom, geometry.holderTop, geometry.firstRowTop)
                : null;
            const bottomSeen = geometry.bottomSpacerPx > 0
                ? overlap(top, bottom, geometry.downTop, geometry.downTop + geometry.bottomSpacerPx)
                : null;
            const seen = topSeen ?? bottomSeen;
            if (!seen) {
                framesInSpacer = 0;
                return;
            }
            frame = view.requestAnimationFrame(onFrame);
            framesInSpacer += 1;
            const current = liveRef.current.state;
            if (framesInSpacer < SPACER_FRAMES_BEFORE_REOPEN || current.openTarget !== null || current.shown !== null || current.shownFrom !== null) {
                return;
            }
            if (Date.now() - lastFocusAtRef.current < FOCUS_SCROLL_GRACE_MS) {
                return;
            }
            const focusIndex = focusKeyRef.current !== null ? liveRef.current.indexByKey.get(focusKeyRef.current) : undefined;
            const visible = viewportRef.current;
            if (focusIndex !== undefined && visible && focusIndex >= visible.lo && focusIndex <= visible.hi) {
                return;
            }
            framesInSpacer = 0;
            const centre = indexAtOffset(geometry, (seen.from + seen.to) / 2);
            if (centre !== null) {
                reopenAround(centre);
            }
        };
        const onScroll = () => {
            armRestCheck(true);
            if (frame === null) {
                frame = view.requestAnimationFrame(onFrame);
            }
        };
        const onFocusMove = (evt: Event) => {
            lastFocusAtRef.current = Date.now();
            const holder = holderRef.current;
            const target = evt.target as Node | null;
            const current = liveRef.current;
            if (!holder || !target || (current.state.start === 0 && current.state.shownFrom === null) || current.state.openTarget !== null) {
                return;
            }
            const holderFollows = (target.compareDocumentPosition(holder) & 4) !== 0;
            if (holder.contains(target) || !holderFollows) {
                return;
            }
            setState(function collapseUnderHeader(from) {
                if (from.openTarget !== null) {
                    return from;
                }
                if (from.start === 0) {
                    return from.shownFrom === null ? from : { ...from, shownFrom: null };
                }
                const end = Math.min(from.items.length, liveRef.current.openRows);
                return { ...from, start: 0, end, residual: 0, belowResidual: 0, epoch: from.epoch + 1, upBlocked: false, shown: null, shownFrom: null };
            });
        };
        scroller.addEventListener("scroll", onScroll, { passive: true });
        scroller.addEventListener("vgp_onfocus", onFocusMove);
        return () => {
            scroller.removeEventListener("scroll", onScroll);
            scroller.removeEventListener("vgp_onfocus", onFocusMove);
            if (frame !== null) {
                view.cancelAnimationFrame(frame);
            }
            if (restTimerRef.current !== null) {
                view.clearTimeout(restTimerRef.current);
                restTimerRef.current = null;
            }
        };
    }, [hasRows, measureEpoch]);

    function overlap(top: number, bottom: number, from: number, to: number) {
        const lo = Math.max(top, from);
        const hi = Math.min(bottom, to);
        return hi - lo > 1 ? { from: lo, to: hi } : null;
    }

    function visibleRange(geometry: Geometry, top: number, bottom: number) {
        const tops = geometry.rowTops;
        let lo = -1;
        let hi = -1;
        for (let i = 0; i < tops.length; i += 1) {
            const rowBottom = i + 1 < tops.length ? tops[i + 1] : geometry.downTop;
            if (rowBottom > top && tops[i] < bottom) {
                if (lo < 0) {
                    lo = i;
                }
                hi = i;
            }
        }
        return lo < 0 ? null : { lo: geometry.start + lo, hi: geometry.start + hi };
    }

    function indexAtOffset(geometry: Geometry, offset: number): number | null {
        const current = liveRef.current;
        const scopeCache = cacheFor(current.scope);
        const { items: listItems, estimate } = current.state;
        if (offset < geometry.firstRowTop) {
            let position = geometry.holderTop + Math.max(0, current.topSpacerPx - current.aboveSumPx);
            for (let i = 0; i < geometry.start; i += 1) {
                position += scopeCache.heights.get(itemKey(listItems[i])) ?? estimate;
                if (position > offset) {
                    return i;
                }
            }
            return Math.max(0, geometry.start - 1);
        }
        let position = geometry.downTop;
        const last = listItems.length;
        for (let i = geometry.end; i < last; i += 1) {
            position += scopeCache.heights.get(itemKey(listItems[i])) ?? estimate;
            if (position > offset) {
                return i;
            }
        }
        return last > 0 ? last - 1 : null;
    }

    function reopenAround(index: number) {
        setState(function reopen(from) {
            const n = from.items.length;
            const start = Math.max(0, index - OPEN_LEAD);
            const end = Math.min(n, Math.max(start + 1, index + OPEN_TRAIL));
            return { ...from, start, end, belowResidual: 0, epoch: from.epoch + 1, upBlocked: false, shown: null, shownFrom: null };
        });
    }

    const marginPx = Math.max(0, sentinelRootMarginPx);
    const ramping = next.shown !== null;
    const rampingAbove = next.shownFrom !== null;
    useEffect(function watchMarkers() {
        const scroller = scrollerRef.current;
        const view = scroller?.ownerDocument.defaultView as PanelWindow | null | undefined;
        if (!scroller || !view) {
            return;
        }
        const mean = meanHeight(cacheFor(scope));
        const leadRows = Math.min(EVICT_LEAD, OPEN_LEAD) - prefetch;
        const margin = mean ? Math.min(marginPx, Math.floor(leadRows * mean)) : marginPx;
        const observers: IntersectionObserver[] = [];
        const up = upMarkerRef.current;
        if (up && next.start > 0 && !rampingAbove) {
            const observer = new view.IntersectionObserver((entries) => {
                if (entries[0]?.isIntersecting) {
                    growUp();
                }
            }, { root: scroller, rootMargin: `${margin}px 0px`, threshold: 0 });
            observer.observe(up);
            observers.push(observer);
        }
        const down = downMarkerRef.current;
        if (down && next.end < count && !ramping) {
            const observer = new view.IntersectionObserver((entries) => {
                if (entries[0]?.isIntersecting) {
                    growDown();
                }
            }, { root: scroller, rootMargin: `${margin}px 0px`, threshold: 0 });
            observer.observe(down);
            observers.push(observer);
        }
        return () => {
            for (const observer of observers) {
                observer.disconnect();
            }
        };
    }, [next.start, next.end, count, marginPx, prefetch, hasRows, measureEpoch, ramping, rampingAbove]);

    const reportedResidualRef = useRef(next.residual);
    const roundedTop = Math.round(topSpacerPx);
    const roundedBottom = Math.round(bottomSpacerPx);
    const roundedResidual = Math.round(next.residual);
    const roundedBelow = Math.round(next.belowResidual);
    useEffect(function reportWindow() {
        if (!debugLabel) {
            return;
        }
        const residualDelta = roundedResidual - reportedResidualRef.current;
        reportedResidualRef.current = roundedResidual;
        const rebase = rebaseAppliedRef.current;
        rebaseAppliedRef.current = null;
        logFocusDebug(
            "window",
            debugLabel,
            `${next.start} ${next.end} top=${roundedTop}px bottom=${roundedBottom}px`
            + ` residual=${roundedResidual} residualDelta=${residualDelta}px unknownAbove=${unknownAbove}`
            + ` mounted=${next.end - next.start} items=${count}`
            + (rebase !== null ? ` rebase=${Math.round(rebase)}` : "")
            + (next.upBlocked ? " upBlocked" : "")
            + (roundedBelow !== 0 ? ` below=${roundedBelow}` : "")
            + (next.shown !== null ? ` shown=${next.shown}` : "")
            + (next.shownFrom !== null ? ` shownFrom=${next.shownFrom}` : "")
        );
    }, [debugLabel, next.start, next.end, roundedTop, roundedBottom, roundedResidual, roundedBelow, unknownAbove, count, next.upBlocked, next.shown, next.shownFrom]);

    return {
        mountedItems,
        start: shownStart,
        topSpacerPx,
        bottomSpacerPx,
        holderRef,
        upMarkerRef,
        downMarkerRef,
        onItemFocus,
        guardTopRow,
        openAt
    };
}

import { Focusable } from "@decky/ui";
import { Fragment, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MutableRefObject, type ReactElement } from "react";
import { pendingLandingKey, type LandingWindows } from "../../focusRecords";
import { useSlidingWindow } from "../../hooks/useSlidingWindow";
import { t } from "../../locales";
import type { OptionsPageActions, OptionsPageState } from "../../pages/OptionsPage";
import type { OptionsTab } from "../../types";
import { resolveGlyphStyle, type ResolvedGlyphStyle } from "../../utils/controllerGlyphs";
import { useUnreadyStartWarning } from "../../utils/multiplayerRoomState";
import { SHORTCUT_BUTTONS, worksOutsidePanel } from "../../utils/options";
import { textSize, titleSize } from "../../utils/scale";
import { useInputProfile } from "../../utils/steamInputProfile";
import { useSteadyWifiOption } from "../../utils/steadyWifiOptions";
import { useFramePacing, useStreamOverlay, useVsync } from "../../utils/streamPlay";
import { BottomFocusAnchor } from "../ui/BottomFocusAnchor";
import { SlidingWindowRows } from "../ui/SlidingWindowRows";
import { OPTIONS_SECTIONS, type OptionsSection, type OptionsSectionId } from "./optionsSections";
import { OptionsSectionHeader } from "./OptionsSectionHeader";
import type { WindowRowProps } from "./OptionRows";

const NAV_ENTER_MAINTAIN_Y = 3;
const ANCHOR_KEY = "options:bottom:anchor";

type RowContext = {
    state: OptionsPageState;
    actions: OptionsPageActions;
    buttonOuterStyle: CSSProperties;
    disabled: boolean;
    clearCacheDisabled: boolean;
    glyphStyle: ResolvedGlyphStyle;
    showGlobalFootnote: boolean;
    unreadyStartWarning: boolean;
    vsync: boolean;
    framePacing: boolean;
    inputProfile: boolean;
    streamOverlay: boolean;
    steadyWifiOn: boolean;
};

export type RowSpec = {
    key: string;
    section: OptionsSectionId;
    fallbacks?: string[];
    when?: (c: RowContext) => boolean;
    render: (c: RowContext & { row: WindowRowProps }) => ReactElement;
};

type BodyItem = { kind: "header"; section: OptionsSection } | { kind: "row"; spec: RowSpec } | { kind: "anchor" };

export type OptionsLandingWindows = LandingWindows & { reveal: (key: string) => boolean };

type OptionsTabBodyProps = {
    tab: OptionsTab;
    tabSpecs: Record<OptionsTab, RowSpec[]>;
    state: OptionsPageState;
    actions: OptionsPageActions;
    buttonOuterStyle: CSSProperties;
    disabled: boolean;
    clearCacheDisabled: boolean;
    landingWindowsRef: MutableRefObject<OptionsLandingWindows | null>;
};

function isStatic(spec: RowSpec): boolean {
    return spec.key.startsWith("static:");
}

function itemFocusKey(item: BodyItem): string {
    if (item.kind === "anchor") {
        return ANCHOR_KEY;
    }
    return item.kind === "header" ? headerKey(item.section.id) : item.spec.key;
}

function headerKey(id: OptionsSectionId): string {
    return `options:section:${id}`;
}

function focusable(item: BodyItem): boolean {
    return item.kind !== "row" || !isStatic(item.spec);
}

function sectionNeighbor(items: BodyItem[], from: number, step: number, section: OptionsSectionId): string | null {
    for (let i = from + step; i >= 0 && i < items.length; i += step) {
        const item = items[i];
        if (item.kind !== "row" || item.spec.section !== section) {
            return null;
        }
        if (!isStatic(item.spec)) {
            return item.spec.key;
        }
    }
    return null;
}

export function OptionsTabBody(props: OptionsTabBodyProps) {
    const { tab, tabSpecs, state, actions, buttonOuterStyle, disabled, clearCacheDisabled, landingWindowsRef } = props;
    const specs = tabSpecs[tab];
    const collapsed = state.optionsCollapsedSections;
    const unreadyStartWarning = useUnreadyStartWarning();
    const vsync = useVsync();
    const framePacing = useFramePacing();
    const inputProfile = useInputProfile();
    const streamOverlay = useStreamOverlay();
    const steadyWifiOn = useSteadyWifiOption("mpSteadyWifi");

    const ctx: RowContext = {
        state,
        actions,
        buttonOuterStyle,
        disabled,
        clearCacheDisabled,
        glyphStyle: resolveGlyphStyle(state.controllerGlyphStyle),
        showGlobalFootnote: SHORTCUT_BUTTONS.some((entry) => worksOutsidePanel(entry.id, state.shortcutBindings[entry.id])),
        unreadyStartWarning,
        vsync,
        framePacing,
        inputProfile,
        streamOverlay,
        steadyWifiOn
    };

    const sections = OPTIONS_SECTIONS.filter((section) => section.tab === tab && (!section.devOnly || state.showDeveloperOptions));
    const shown = new Set(sections.map((section) => section.id));
    const visible = specs.filter((spec) => shown.has(spec.section) && (!spec.when || spec.when(ctx)));
    const signature = `${sections.map((section) => section.id).join("|")}#${visible.map((spec) => spec.key).join("|")}#${[...collapsed].sort().join("|")}`;
    const items = useMemo(() => {
        const out: BodyItem[] = [];
        for (const section of sections) {
            out.push({ kind: "header", section });
            if (collapsed.includes(section.id)) {
                continue;
            }
            for (const spec of visible) {
                if (spec.section === section.id) {
                    out.push({ kind: "row", spec });
                }
            }
        }
        out.push({ kind: "anchor" });
        return out;
    }, [signature]);

    const [openFirst] = useState(() => pendingLandingKey("options") ?? undefined);
    const list = useSlidingWindow({
        items,
        itemKey: itemFocusKey,
        focusKeyFor: itemFocusKey,
        windowId: `options:${tab}`,
        heightScope: [`options:${tab}`, state.language, textSize(12), titleSize(12), String(buttonOuterStyle.marginBottom), state.controllerGlyphStyle, state.optionsHeaderStyle].join("|"),
        dynamicLoading: true,
        initialRows: 14,
        rowStep: 14,
        prefetchDistance: 8,
        sentinelRootMarginPx: 600,
        resetKey: tab,
        openFirst
    });

    const chains = useMemo(() => {
        const out = new Map<string, string[]>();
        const headers = items.filter((item) => item.kind === "header");
        headers.forEach((item, index) => {
            const chain = [headers[index + 1], headers[index - 1]]
                .filter((neighbor) => neighbor !== undefined)
                .map((neighbor) => itemFocusKey(neighbor));
            out.set(itemFocusKey(item), [...chain, `options:tab:${tab}`]);
        });
        items.forEach((item, index) => {
            if (item.kind !== "row" || isStatic(item.spec)) {
                return;
            }
            const chain = [...(item.spec.fallbacks ?? [])];
            for (const key of [sectionNeighbor(items, index, 1, item.spec.section), sectionNeighbor(items, index, -1, item.spec.section)]) {
                if (key && !chain.includes(key)) {
                    chain.push(key);
                }
            }
            chain.push(headerKey(item.spec.section), `options:tab:${tab}`);
            out.set(item.spec.key, chain);
        });
        return out;
    }, [items, tab]);

    const homes = useMemo(() => {
        const out = new Map<string, { section: OptionsSection; spec: RowSpec | null }>();
        for (const section of OPTIONS_SECTIONS) {
            out.set(headerKey(section.id), { section, spec: null });
        }
        for (const spec of Object.values(tabSpecs).flat()) {
            const section = OPTIONS_SECTIONS.find((entry) => entry.id === spec.section);
            if (section && !isStatic(spec)) {
                out.set(spec.key, { section, spec });
            }
        }
        return out;
    }, [tabSpecs]);

    function reveal(key: string): boolean {
        const home = homes.get(key);
        if (!home || (home.section.devOnly && !state.showDeveloperOptions) || (home.spec?.when && !home.spec.when(ctx))) {
            return false;
        }
        let changed = false;
        if (home.section.tab !== tab) {
            actions.onSelectOptionsTab(home.section.tab);
            changed = true;
        }
        if (home.spec && collapsed.includes(home.section.id)) {
            actions.onSetOptionsSectionCollapsed(home.section.id, false);
            changed = true;
        }
        return changed;
    }

    const windows: OptionsLandingWindows = {
        holds: (key) => items.some((item) => focusable(item) && itemFocusKey(item) === key),
        open: (key) => list.openAt(key),
        reveal
    };
    landingWindowsRef.current = windows;
    const windowsRef = useRef(windows);
    windowsRef.current = windows;
    useLayoutEffect(() => () => {
        if (landingWindowsRef.current === windowsRef.current) {
            landingWindowsRef.current = null;
        }
    }, [landingWindowsRef]);

    let guardAt = list.start;
    while (guardAt < list.start + list.mountedItems.length && !focusable(items[guardAt])) {
        guardAt += 1;
    }

    function renderItem(item: BodyItem, at: number) {
        if (item.kind === "anchor") {
            return (
                <div key={ANCHOR_KEY}>
                    <BottomFocusAnchor
                        focusKey={ANCHOR_KEY}
                        onGamepadFocus={() => list.onItemFocus(at)}
                        onClick={() => {
                            if (state.showDeveloperOptions && tab === "advanced") {
                                void actions.onPreviewBootCat();
                            }
                        }}
                    />
                </div>
            );
        }
        const key = itemFocusKey(item);
        const row: WindowRowProps = {
            focusKey: key,
            focusFallback: chains.get(key),
            onGamepadFocus: () => list.onItemFocus(at),
            onGamepadDirection: at === guardAt ? list.guardTopRow(list.start) : undefined
        };
        if (item.kind === "header") {
            const { id, titleKey } = item.section;
            const folded = collapsed.includes(id);
            return (
                <OptionsSectionHeader
                    key={key}
                    label={t(state.language, titleKey)}
                    collapsed={folded}
                    preserveCase={state.optionsHeaderStyle === "typed"}
                    row={row}
                    onToggle={() => actions.onSetOptionsSectionCollapsed(id, !folded)}
                />
            );
        }
        return <Fragment key={item.spec.key}>{item.spec.render({ ...ctx, row })}</Fragment>;
    }

    return (
        <Focusable flow-children="column" resetNavOnEntry navEntryPreferPosition={NAV_ENTER_MAINTAIN_Y}>
            <SlidingWindowRows list={list}>
                {list.mountedItems.map((item, index) => renderItem(item, list.start + index))}
            </SlidingWindowRows>
        </Focusable>
    );
}

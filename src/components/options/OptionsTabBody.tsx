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
import { SectionTitle } from "../ui/SectionTitle";
import { SlidingWindowRows } from "../ui/SlidingWindowRows";
import { OPTIONS_SECTIONS, type OptionsSection, type OptionsSectionId } from "./optionsSections";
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

type OptionsTabBodyProps = {
    tab: OptionsTab;
    specs: RowSpec[];
    state: OptionsPageState;
    actions: OptionsPageActions;
    buttonOuterStyle: CSSProperties;
    disabled: boolean;
    clearCacheDisabled: boolean;
    landingWindowsRef: MutableRefObject<LandingWindows | null>;
};

function isStatic(spec: RowSpec): boolean {
    return spec.key.startsWith("static:");
}

function itemFocusKey(item: BodyItem): string {
    if (item.kind === "anchor") {
        return ANCHOR_KEY;
    }
    return item.kind === "header" ? `static:options:section:${item.section.id}` : item.spec.key;
}

function focusable(item: BodyItem): boolean {
    return item.kind === "anchor" || (item.kind === "row" && !isStatic(item.spec));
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
    const { tab, specs, state, actions, buttonOuterStyle, disabled, clearCacheDisabled, landingWindowsRef } = props;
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
    const signature = `${sections.map((section) => section.id).join("|")}#${visible.map((spec) => spec.key).join("|")}`;
    const items = useMemo(() => {
        const out: BodyItem[] = [];
        for (const section of sections) {
            out.push({ kind: "header", section });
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
        heightScope: [`options:${tab}`, state.language, textSize(12), titleSize(12), String(buttonOuterStyle.marginBottom), state.controllerGlyphStyle].join("|"),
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
            chain.push(`options:tab:${tab}`);
            out.set(item.spec.key, chain);
        });
        return out;
    }, [items, tab]);

    const windows: LandingWindows = {
        holds: (key) => items.some((item) => focusable(item) && itemFocusKey(item) === key),
        open: (key) => list.openAt(key)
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
        if (item.kind === "header") {
            return <SectionTitle key={itemFocusKey(item)} label={t(state.language, item.section.titleKey)} />;
        }
        const row: WindowRowProps = {
            focusKey: item.spec.key,
            focusFallback: chains.get(item.spec.key),
            onGamepadFocus: () => list.onItemFocus(at),
            onGamepadDirection: at === guardAt ? list.guardTopRow(list.start) : undefined
        };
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

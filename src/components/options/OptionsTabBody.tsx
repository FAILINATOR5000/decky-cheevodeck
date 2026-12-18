import { Focusable, PanelSectionRow } from "@decky/ui";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MutableRefObject, type ReactElement } from "react";
import { landOnTop, pendingLandingKey, type LandingWindows } from "../../focusRecords";
import { findScroller, useSlidingWindow } from "../../hooks/useSlidingWindow";
import { t } from "../../locales";
import type { OptionsPageActions, OptionsPageState } from "../../pages/OptionsPage";
import type { OptionsTab } from "../../types";
import { resolveGlyphStyle, type ResolvedGlyphStyle } from "../../utils/controllerGlyphs";
import { useUnreadyStartWarning } from "../../utils/multiplayerRoomState";
import { BUTTON_OPTIONS } from "../../utils/gamepadButtons";
import { modalEchoPending } from "../../utils/modalRegistry";
import { playOkSound } from "../../utils/navSound";
import { SHORTCUT_BUTTONS, worksOutsidePanel } from "../../utils/options";
import { getCurrentTitleScale, scaleMultiplier, textSize, titleSize } from "../../utils/scale";
import { useInputProfile } from "../../utils/steamInputProfile";
import { useSteadyWifiOption } from "../../utils/steadyWifiOptions";
import { useFramePacing, useStreamOverlay, useVsync } from "../../utils/streamPlay";
import { ActionLink } from "../ui/ActionLink";
import { BottomFocusAnchor } from "../ui/BottomFocusAnchor";
import { ButtonPrompt } from "../ui/ButtonPrompt";
import { SlidingWindowRows } from "../ui/SlidingWindowRows";
import { OPTIONS_SECTIONS, type OptionsSection, type OptionsSectionId } from "./optionsSections";
import { OptionsSectionHeader } from "./OptionsSectionHeader";
import type { WindowRowProps } from "./OptionRows";

const NAV_ENTER_MAINTAIN_Y = 3;
const GLIDE_EDGE_PX = 8;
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

type NavNode = { m_element?: HTMLElement };

function leadIn(element: HTMLElement, scroller: HTMLElement) {
    const band = scroller.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    if (box.bottom > band.bottom) {
        scroller.scrollTo({ top: scroller.scrollTop + (box.bottom - band.bottom) + GLIDE_EDGE_PX, behavior: "auto" });
    }
    else if (box.top < band.top) {
        scroller.scrollTo({ top: scroller.scrollTop + (box.top - band.top) - GLIDE_EDGE_PX, behavior: "auto" });
    }
}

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

function jumpKey(id: OptionsSectionId): string {
    return `options:jump:${id}`;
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
    const [glideTo, setGlideTo] = useState<string | null>(null);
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

    const firstLink = jumpKey(sections[0].id);
    const chains = useMemo(() => {
        const out = new Map<string, string[]>();
        const headers = items.filter((item) => item.kind === "header");
        headers.forEach((item, index) => {
            const chain = [headers[index + 1], headers[index - 1]]
                .filter((neighbor) => neighbor !== undefined)
                .map((neighbor) => itemFocusKey(neighbor));
            out.set(itemFocusKey(item), [...chain, firstLink, `options:tab:${tab}`]);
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
            chain.push(headerKey(item.spec.section), firstLink, `options:tab:${tab}`);
            out.set(item.spec.key, chain);
        });
        return out;
    }, [items, tab, firstLink]);

    const homes = useMemo(() => {
        const out = new Map<string, { section: OptionsSection; spec: RowSpec | null }>();
        for (const section of OPTIONS_SECTIONS) {
            out.set(headerKey(section.id), { section, spec: null });
            out.set(jumpKey(section.id), { section, spec: null });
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
        open: (key) => list.openAt(key, { fillAbove: key === glideTo }),
        reveal
    };
    landingWindowsRef.current = windows;
    const ledInRef = useRef<string | null>(null);
    useLayoutEffect(() => {
        if (!glideTo?.startsWith("options:section:")) {
            ledInRef.current = null;
            return;
        }
        if (ledInRef.current === glideTo) {
            return;
        }
        const element = list.holderRef.current?.querySelector<HTMLElement>(`[data-focus-key="${glideTo}"]`);
        const scroller = element ? findScroller(element) : null;
        if (!element || !scroller) {
            return;
        }
        ledInRef.current = glideTo;
        leadIn(element, scroller);
    });

    useEffect(() => {
        const scroller = glideTo && list.holderRef.current ? findScroller(list.holderRef.current) : null;
        if (!scroller) {
            return;
        }
        const onFocus = (evt: Event) => {
            const key = (evt.target as Element | null)?.closest?.("[data-focus-key]")?.getAttribute("data-focus-key");
            if (key !== glideTo) {
                setGlideTo(null);
            }
        };
        scroller.addEventListener("vgp_onfocus", onFocus);
        return () => scroller.removeEventListener("vgp_onfocus", onFocus);
    }, [glideTo]);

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

    const sectionOf = new Map<string, OptionsSectionId>();
    for (const item of items) {
        if (item.kind === "header") {
            sectionOf.set(headerKey(item.section.id), item.section.id);
        }
        else if (item.kind === "row") {
            sectionOf.set(item.spec.key, item.spec.section);
        }
    }
    sectionOf.set(ANCHOR_KEY, sections[sections.length - 1].id);

    function onRowsButtonDown(evt: { detail?: { button?: number; is_repeat?: boolean } }) {
        if (evt.detail?.button !== BUTTON_OPTIONS || evt.detail?.is_repeat || state.mouseKeyboardMode) {
            return;
        }
        if (modalEchoPending()) {
            return;
        }
        const event = evt as unknown as { target: EventTarget | null; stopPropagation: () => void };
        let node = event.target as Element | null;
        let section: OptionsSectionId | undefined;
        while (node && !section) {
            const keyed: Element | null = node.closest("[data-focus-key]");
            if (!keyed) {
                break;
            }
            section = sectionOf.get(keyed.getAttribute("data-focus-key") ?? "");
            node = keyed.parentElement;
        }
        if (!section) {
            return;
        }
        event.stopPropagation();
        playOkSound();
        setGlideTo(jumpKey(section));
        landOnTop("options", jumpKey(section), { placeholder: false });
    }

    function jumpTo(id: OptionsSectionId) {
        playOkSound();
        setGlideTo(headerKey(id));
        if (collapsed.includes(id)) {
            actions.onSetOptionsSectionCollapsed(id, false);
        }
        landOnTop("options", headerKey(id), { placeholder: false });
    }

    function glide(focused: NavNode): boolean {
        const target = glideTo;
        setGlideTo(null);
        ledInRef.current = null;
        const element = focused.m_element;
        const scroller = element ? findScroller(element) : null;
        if (!element || !scroller) {
            return false;
        }
        if (element.closest("[data-focus-key]")?.getAttribute("data-focus-key") !== target) {
            const band = scroller.getBoundingClientRect();
            const box = element.getBoundingClientRect();
            const at = scroller.scrollTop;
            const off = box.top < band.top ? box.top - band.top : box.bottom > band.bottom ? box.bottom - band.bottom : 0;
            if (off !== 0) {
                scroller.scrollTo({ top: at + off, behavior: "smooth" });
            }
            return true;
        }
        leadIn(element, scroller);
        const band = scroller.getBoundingClientRect();
        const box = element.getBoundingClientRect();
        const max = scroller.scrollHeight - scroller.clientHeight;
        const center = Math.max(0, Math.min(max, scroller.scrollTop + (box.top - band.top) - (band.height - box.height) / 2));
        scroller.scrollTo({ top: center, behavior: "smooth" });
        return true;
    }

    const rowsLegend = state.mouseKeyboardMode ? undefined : { [BUTTON_OPTIONS]: t(state.language, "Jump Back") };

    return (
        <>
            <PanelSectionRow>
                <div
                    style={{
                        padding: "8px 0 4px",
                        fontSize: `${scaleMultiplier(getCurrentTitleScale())}em`,
                        fontWeight: 700,
                        textAlign: "center",
                        overflowWrap: "break-word",
                        textTransform: state.optionsHeaderStyle === "typed" ? "none" : "uppercase"
                    }}
                >
                    {state.mouseKeyboardMode
                        ? t(state.language, "Jump to...")
                        : <ButtonPrompt language={state.language} textKey="Jump to... ({{button}} Jump Back)" button="y" inline fontSize={titleSize(16)} />}
                </div>
            </PanelSectionRow>
            {sections.map((section, index) => (
                <PanelSectionRow key={jumpKey(section.id)}>
                    <ActionLink
                        block
                        focusKey={jumpKey(section.id)}
                        focusFallback={[
                            ...(index + 1 < sections.length ? [jumpKey(sections[index + 1].id)] : []),
                            ...(index > 0 ? [jumpKey(sections[index - 1].id)] : []),
                            `options:tab:${tab}`
                        ]}
                        fontSize={textSize(14)}
                        fnScrollIntoViewHandler={glideTo === jumpKey(section.id) ? glide : undefined}
                        onActivate={() => jumpTo(section.id)}
                    >
                        {t(state.language, section.titleKey)}
                    </ActionLink>
                </PanelSectionRow>
            ))}
            <Focusable
                flow-children="column"
                resetNavOnEntry
                navEntryPreferPosition={NAV_ENTER_MAINTAIN_Y}
                onButtonDown={onRowsButtonDown}
                actionDescriptionMap={rowsLegend}
                scrollIntoViewWhenChildFocused={glideTo?.startsWith("options:section:") ? "force" : undefined}
                fnScrollIntoViewHandler={glideTo?.startsWith("options:section:") ? glide : undefined}
            >
                <SlidingWindowRows list={list}>
                    {list.mountedItems.map((item, index) => renderItem(item, list.start + index))}
                </SlidingWindowRows>
            </Focusable>
        </>
    );
}

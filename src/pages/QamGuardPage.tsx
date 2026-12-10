import { useCallback, useRef, useState, type RefObject } from "react";
import { Focusable, PanelSectionRow } from "@decky/ui";
import { PanelSection } from "../components/ui/PanelSection";
import { BackButton } from "../components/ui/BackButton";
import { PageHelpButton, PageNavStrip } from "../components/ui/PageNavStrip";
import { SubTabButton } from "../components/ui/SubTabButton";
import { OptionButton, OptionToggle } from "../components/options/OptionRows";
import { InfoText } from "../components/ui/InfoText";
import { IncidentCard } from "../components/stormbreaker/IncidentCard";
import { ProtectionStatus, protectionLevel } from "../components/stormbreaker/ProtectionStatus";
import { useStormbreakerLogController } from "../hooks/useStormbreakerLogController";
import { useSlidingWindow } from "../hooks/useSlidingWindow";
import { SlidingWindowRows } from "../components/ui/SlidingWindowRows";
import { t, type LanguageCode } from "../locales";
import type { ButtonSpacing, FreezeIncident, ViewKey } from "../types";
import { regularButtonSpacingStyle } from "../utils/style";
import { textSize } from "../utils/scale";
import { standaloneClaim } from "../utils/stormbreaker";
import { usePageLanding } from "../focusRecords";
import { skipWhileHidden } from "../components/panel/skipWhileHidden";

const BACK_BUTTON_SCROLL_MARGIN_PX = 24;

type QamGuardTab = "status" | "logs";

const TABS: { value: QamGuardTab; labelKey: string; focusKey: string }[] = [
    { value: "status", labelKey: "Status", focusKey: "qamGuard:tab:status" },
    { value: "logs", labelKey: "Logs", focusKey: "qamGuard:tab:logs" }
];

let openTab: QamGuardTab = "status";

export function openStormbreakerOnStatus(): void {
    openTab = "status";
}

type QamGuardPageState = {
    view: ViewKey;
    language: LanguageCode;
    buttonSpacing: ButtonSpacing;
    loading: boolean;
    saving: boolean;
    automaticRecovery: boolean;
    recoveryButtonCombo: boolean;
    recoveryLogs: boolean;
    stormbreaker: boolean;
    catchClosedStorms: boolean;
    dynamicInitialRows: number;
    dynamicRowStep: number;
    dynamicPrefetchDistance: number;
    dynamicSentinelRootMargin: number;
};

type QamGuardPageActions = {
    onBack: () => void | Promise<void>;
    onHome: () => void | Promise<void>;
    onToggleAutomaticRecovery: (nextValue: boolean) => void | Promise<void>;
    onToggleRecoveryButtonCombo: (nextValue: boolean) => void | Promise<void>;
    onToggleRecoveryLogs: (nextValue: boolean) => void | Promise<void>;
    onToggleStormbreaker: (nextValue: boolean) => void | Promise<void>;
    onToggleCatchClosedStorms: (nextValue: boolean) => void | Promise<void>;
    onClearRecoveryLogs: () => void | Promise<void>;
};

type QamGuardPageProps = {
    state: QamGuardPageState;
    actions: QamGuardPageActions;
};

function QamGuardPage(props: QamGuardPageProps) {
    if (props.state.view !== "qamGuard") {
        return null;
    }
    return <QamGuardView state={props.state} actions={props.actions} />;
}

function QamGuardView(props: QamGuardPageProps) {
    const { state, actions } = props;
    const { language } = state;
    const [tab, setTab] = useState<QamGuardTab>(openTab);
    const log = useStormbreakerLogController({ isActive: state.view === "qamGuard" });
    const { totals, entries, standingDown, loaded } = log.state;
    const openCardRef = useRef<((key: string) => void) | null>(null);

    function changeTab(next: QamGuardTab) {
        openTab = next;
        setTab(next);
    }

    usePageLanding({
        view: "qamGuard",
        tabPath: [tab],
        restoreTabPath: ([next]) => {
            const wanted = TABS.find((entry) => entry.value === next);
            if (!wanted || wanted.value === tab) {
                return false;
            }
            changeTab(wanted.value);
            return true;
        },
        defaultKey: "qamGuard:back",
        ready: tab === "status" || loaded,
        holds: (key) => entries.some((incident) => `qamGuard:card:${incident.id}` === key),
        open: (key) => openCardRef.current?.(key)
    });

    const disabled = state.loading || state.saving;
    const buttonOuterStyle = regularButtonSpacingStyle(state.buttonSpacing);
    const claim = standaloneClaim();

    const statusBody = (
        <>
            <ProtectionStatus
                language={language}
                level={protectionLevel({
                    stormbreaker: state.stormbreaker,
                    automaticRecovery: state.automaticRecovery,
                    standingDown,
                    claimStormbreaker: claim?.stormbreaker === true,
                    claimAutomaticRecovery: claim?.automaticRecovery === true
                })}
                totals={totals}
                standingDown={standingDown}
                loaded={loaded}
            />
            <OptionToggle
                outerStyle={buttonOuterStyle}
                focusKey="qamGuard:toggle:stormbreaker"
                label={t(language, "Stormbreaker")}
                value={state.stormbreaker}
                onChange={actions.onToggleStormbreaker}
                disabled={disabled}
                help={t(language, "help_stormbreaker")}
            />
            {claim?.stormbreaker && (
                <PanelSectionRow>
                    <InfoText>{t(language, "Handled by the Stormbreaker plugin")}</InfoText>
                </PanelSectionRow>
            )}
            <OptionToggle
                outerStyle={buttonOuterStyle}
                focusKey="qamGuard:toggle:catchClosedStorms"
                label={t(language, "Catch Closed Storms")}
                value={state.catchClosedStorms}
                onChange={actions.onToggleCatchClosedStorms}
                disabled={disabled}
                help={t(language, "help_catch_closed_storms")}
            />
            <OptionToggle
                outerStyle={buttonOuterStyle}
                focusKey="qamGuard:toggle:automaticRecovery"
                label={t(language, "Automatic Recovery")}
                value={state.automaticRecovery}
                onChange={actions.onToggleAutomaticRecovery}
                disabled={disabled}
                help={t(language, "help_automatic_recovery")}
            />
            {claim?.automaticRecovery && (
                <PanelSectionRow>
                    <InfoText>{t(language, "Handled by the Stormbreaker plugin")}</InfoText>
                </PanelSectionRow>
            )}
            <OptionToggle
                outerStyle={buttonOuterStyle}
                focusKey="qamGuard:toggle:recoveryButtonCombo"
                label={t(language, "Recovery Button Combo")}
                value={state.recoveryButtonCombo}
                onChange={actions.onToggleRecoveryButtonCombo}
                disabled={disabled}
                help={t(language, "help_recovery_button_combo")}
            />
            <OptionToggle
                outerStyle={buttonOuterStyle}
                focusKey="qamGuard:toggle:recoveryLogs"
                label={t(language, "Save Recovery Logs")}
                value={state.recoveryLogs}
                onChange={actions.onToggleRecoveryLogs}
                disabled={disabled}
                help={t(language, "help_recovery_logs")}
            />
            <OptionButton
                outerStyle={buttonOuterStyle}
                focusKey="qamGuard:clear-recovery-logs"
                onClick={actions.onClearRecoveryLogs}
                disabled={disabled}
                label={t(language, "Clear Recovery Logs")}
                help={t(language, "help_clear_recovery_logs")}
            />
        </>
    );

    return (
        <PanelSection key="qamGuard:view">
            <PageNavStrip
                title={t(language, "Stormbreaker")}
                buttonSpacing={state.buttonSpacing}
                onHome={actions.onHome}
                help={<PageHelpButton focusKey="qamGuard:guide" guide="stormbreaker" />}
            />

            <BackButton
                label={t(language, "Back")}
                focusKey="qamGuard:back"
                navAutoFocus
                buttonSpacing={state.buttonSpacing}
                onClick={actions.onBack}
                scrollMarginTop={BACK_BUTTON_SCROLL_MARGIN_PX}
            />

            <Focusable
                flow-children="row"
                style={{ width: "100%", display: "flex", gap: "6px", margin: "6px 0 4px 0" }}
            >
                {TABS.map((entry) => (
                    <SubTabButton
                        key={entry.value}
                        label={t(language, entry.labelKey)}
                        active={tab === entry.value}
                        onClick={() => changeTab(entry.value)}
                        focusKey={entry.focusKey}
                    />
                ))}
            </Focusable>

            <Focusable key={`qamGuard:tab:${tab}`} resetNavOnEntry>
                {tab === "status" ? statusBody : (
                    <IncidentLog
                        state={state}
                        entries={entries}
                        loaded={loaded}
                        openCardRef={openCardRef}
                    />
                )}
            </Focusable>
        </PanelSection>
    );
}

function IncidentLog(props: {
    state: QamGuardPageState;
    entries: FreezeIncident[];
    loaded: boolean;
    openCardRef: RefObject<((key: string) => void) | null>;
}) {
    const { state, entries } = props;
    const { language } = state;
    const cardWindow = useSlidingWindow({
        items: entries,
        itemKey: (incident) => incident.id,
        focusKeyFor: (incident) => `qamGuard:card:${incident.id}`,
        windowId: "qamguard:incidents",
        heightScope: ["qamguard:incidents", language, textSize(12)].join("|"),
        dynamicLoading: true,
        initialRows: state.dynamicInitialRows,
        rowStep: state.dynamicRowStep,
        prefetchDistance: state.dynamicPrefetchDistance,
        sentinelRootMarginPx: state.dynamicSentinelRootMargin,
        resetKey: "qamGuard:log",
        debugLabel: "qamguard:incidents"
    });
    props.openCardRef.current = cardWindow.openAt;
    const itemFocusRef = useRef(cardWindow.onItemFocus);
    itemFocusRef.current = cardWindow.onItemFocus;
    const onCardFocus = useCallback((index: number) => itemFocusRef.current(index), []);

    return (
        <>
            {props.loaded && entries.length === 0 && (
                <PanelSectionRow>
                    <InfoText>{t(language, "No incidents yet.")}</InfoText>
                </PanelSectionRow>
            )}
            <SlidingWindowRows list={cardWindow}>
                {cardWindow.mountedItems.map((incident, index) => (
                    <IncidentCard
                        key={incident.id}
                        incident={incident}
                        language={language}
                        index={cardWindow.start + index}
                        onCardFocus={onCardFocus}
                        onGamepadDirection={cardWindow.guardTopRow(cardWindow.start + index)}
                    />
                ))}
            </SlidingWindowRows>
        </>
    );
}

export default skipWhileHidden(QamGuardPage, (props) => props.state.view === "qamGuard");

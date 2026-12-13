import { useMemo } from "react";
import { PanelSectionRow } from "@decky/ui";
import { PanelSection } from "../ui/PanelSection";
import { LabeledRow } from "../ui/LabeledRow";
import { ReorderStrip } from "../ui/ReorderStrip";
import { TrackedButtonHints } from "./TrackedButtonHints";
import { TrackedEmptyMessage } from "./TrackedEmptyMessage";
import { groupIdsForTrackedTarget, largestTrackedGroupSize, TrackedListBody } from "./TrackedListBody";
import type { FocusClaimController } from "../../hooks/useFocusClaim";
import { ErrorText } from "../ui/ErrorText";
import { InfoText } from "../ui/InfoText";
import type { LanguageCode } from "../../locales";
import { localizeRuntimeText, t } from "../../locales";
import type {
    AchievementRow,
    AchievementStyle,
    HeaderStyle,
    ButtonSpacing,
    ControllerGlyphStyle,
    Payload,
    ReorderDirection,
    TrackedAchievementAction,
    TrackedAchievementSort,
    TrackedNotes,
    TrackedNotesColor,
    UiSize
} from "../../types";
import {
    nextTrackedAchievementAction,
    nextTrackedAchievementSort,
    trackedAchievementActionLabel,
    trackedAchievementSortLabel
} from "../../utils/achievements";
import { regularButtonSpacingStyle } from "../../utils/style";

type OtherGamesDrillInBodyProps = {
    language: LanguageCode;
    showTitle: boolean;
    mouseKeyboardMode: boolean;
    controllerGlyphStyle: ControllerGlyphStyle;
    payload: Payload | null;
    payloadLoading: boolean;
    payloadError: string | null;
    trackedReady: boolean;
    trackedAchievements: AchievementRow[];
    trackedIds: number[];
    notesByAchievementId: TrackedNotes;
    notesColorByAchievementId: TrackedNotesColor;
    sort: TrackedAchievementSort;
    showIcons: boolean;
    achievementStyle: AchievementStyle;
    trackedHeaderStyle: HeaderStyle;
    uiSize: UiSize;
    topPadding: number;
    blockPadding: number;
    dynamicLoading: boolean;
    dynamicInitialRows: number;
    dynamicRowStep: number;
    dynamicPrefetchDistance: number;
    dynamicSentinelRootMargin: number;
    trackedValidating: boolean;
    busy: boolean;
    showRetroPoints: boolean;
    trackedAchievementAction: TrackedAchievementAction;
    reorderTargetId: number | null;
    tagMarkedIds: ReadonlySet<number>;
    lastTag: string | null;
    onToggleTagMark: (achievement: AchievementRow) => void;
    reorderViaSwap?: boolean;
    onAchievementClick: (achievement: AchievementRow, trackedAchievements: AchievementRow[]) => void | Promise<void>;
    onUntrack: (achievement: AchievementRow) => void | Promise<void>;
    onEditNote: (achievement: AchievementRow) => void;
    rowClaim?: FocusClaimController;
    openAtKey?: string;
    openFirstKey?: string;
    onOpenAtHeld?: () => void;
    collapsedTags: string[];
    onToggleCollapsedTag: (key: string) => void;
    onReorderPick: (achievementId: number, allowSwap: boolean) => void | Promise<void>;
    onReorderMove: (direction: ReorderDirection, groupIds?: number[] | null) => void | Promise<void>;
    onReorderToward: (landedAchievementId: number, groupIds?: number[] | null) => void;
};

export function OtherGamesDrillInBody(props: OtherGamesDrillInBodyProps) {
    const {
        language,
        showTitle,
        mouseKeyboardMode,
        controllerGlyphStyle,
        payload,
        payloadLoading,
        payloadError,
        trackedReady,
        trackedAchievements,
        trackedIds,
        notesByAchievementId,
        notesColorByAchievementId,
        sort,
        showIcons,
        achievementStyle,
        trackedHeaderStyle,
        uiSize,
        topPadding,
        blockPadding,
        dynamicLoading,
        dynamicInitialRows,
        dynamicRowStep,
        dynamicPrefetchDistance,
        dynamicSentinelRootMargin,
        trackedValidating,
        busy,
        showRetroPoints,
        trackedAchievementAction,
        reorderTargetId,
        tagMarkedIds,
        lastTag,
        onToggleTagMark,
        reorderViaSwap,
        onAchievementClick,
        onUntrack,
        onEditNote,
        rowClaim,
        openAtKey,
        openFirstKey,
        onOpenAtHeld,
        collapsedTags,
        onToggleCollapsedTag,
        onReorderPick,
        onReorderMove,
        onReorderToward
    } = props;

    const collapsedSet = useMemo(() => new Set(collapsedTags), [collapsedTags]);
    const sectionTitle = t(language, "Tracked ({{count}})", { count: trackedAchievements.length });
    const gameTitle = showTitle ? payload?.title?.trim() || "" : "";

    const reorderableSize = largestTrackedGroupSize(trackedAchievements, notesByAchievementId);
    const reorderAvailable = sort === "manual" && reorderableSize >= 2;
    const gamepadRowActions = !mouseKeyboardMode && payload !== null;

    function handleRowFollow(landedAchievementId: number) {
        if (reorderTargetId === null) {
            return;
        }
        onReorderToward(
            landedAchievementId,
            groupIdsForTrackedTarget(trackedAchievements, notesByAchievementId, reorderTargetId)
        );
    }

    function handleStripMove(direction: ReorderDirection) {
        const groupIds = groupIdsForTrackedTarget(
            trackedAchievements,
            notesByAchievementId,
            reorderTargetId
        );
        void onReorderMove(direction, groupIds);
    }

    function handleRowUntrack(achievement: AchievementRow) {
        if (trackedValidating || busy) {
            return;
        }
        void onUntrack(achievement);
    }

    function handleRowEditNote(achievement: AchievementRow) {
        if (trackedValidating || busy) {
            return;
        }
        onEditNote(achievement);
    }

    function handleRowReorderPick(achievement: AchievementRow) {
        if (trackedValidating || busy) {
            return;
        }
        void onReorderPick(achievement.id, false);
    }

    function renderBody() {
        if (payloadError) {
            return (
                <PanelSection title={t(language, "Tracked")} headerStyle={trackedHeaderStyle}>
                    <PanelSectionRow>
                        <ErrorText>{localizeRuntimeText(language, payloadError)}</ErrorText>
                    </PanelSectionRow>
                </PanelSection>
            );
        }

        if (!payload || payloadLoading) {
            return null;
        }

        return (
            <>
                {mouseKeyboardMode && trackedAchievementAction === "reorder" && trackedReady && (
                    <div style={{ marginTop: "8px", marginBottom: "16px" }}>
                        <ReorderStrip
                            targetId={reorderTargetId}
                            onMove={handleStripMove}
                        />
                        <PanelSection>
                            <PanelSectionRow>
                                <div style={{ marginTop: "8px" }}>
                                    <InfoText>{t(language, "reorder_help_tracked")}</InfoText>
                                </div>
                            </PanelSectionRow>
                        </PanelSection>
                    </div>
                )}
                <TrackedListBody
                    language={language}
                    payload={payload}
                    trackedReady={trackedReady}
                    trackedAchievements={trackedAchievements}
                    trackedIds={trackedIds}
                    notesByAchievementId={notesByAchievementId}
                    notesColorByAchievementId={notesColorByAchievementId}
                    showIcons={showIcons}
                    achievementStyle={achievementStyle}
                    uiSize={uiSize}
                    topPadding={topPadding}
                    blockPadding={blockPadding}
                    title={sectionTitle}
                    emptyMessage={
                        <TrackedEmptyMessage
                            language={language}
                            style={controllerGlyphStyle}
                            mouseKeyboardMode={mouseKeyboardMode}
                        />
                    }
                    dynamicLoading={dynamicLoading}
                    dynamicInitialRows={dynamicInitialRows}
                    dynamicRowStep={dynamicRowStep}
                    dynamicPrefetchDistance={dynamicPrefetchDistance}
                    dynamicSentinelRootMargin={dynamicSentinelRootMargin}
                    trackedValidating={trackedValidating}
                    busy={busy}
                    showRetroPoints={showRetroPoints}
                    reorderTargetId={reorderTargetId}
                    tagMarkedIds={tagMarkedIds}
                    reorderViaSwap={reorderViaSwap}
                    rowClaim={rowClaim}
                    openAtKey={openAtKey}
                    onOpenAtHeld={onOpenAtHeld}
                    openFirstKey={openFirstKey}
                    sortFocusKey="tracked:drillin:sort"
                    collapsedKeys={collapsedSet}
                    onToggleCollapsed={onToggleCollapsedTag}
                    collapseDisabled={reorderTargetId !== null}
                    headerStyle={trackedHeaderStyle}
                    onAchievementClick={onAchievementClick}
                    onAchievementTrackToggle={gamepadRowActions ? handleRowUntrack : undefined}
                    onAchievementNote={gamepadRowActions ? handleRowEditNote : undefined}
                    onAchievementReorderPick={gamepadRowActions && reorderAvailable ? handleRowReorderPick : undefined}
                    onAchievementTagMark={gamepadRowActions && lastTag ? onToggleTagMark : undefined}
                    onAchievementReorderToward={gamepadRowActions && reorderAvailable ? handleRowFollow : undefined}
                />
            </>
        );
    }

    return (
        <>
            {gameTitle && (
                <PanelSectionRow>
                    <div
                        style={{
                            fontWeight: 700,
                            textAlign: "center",
                            padding: "4px 0",
                            marginBottom: "8px"
                        }}
                    >
                        {gameTitle}
                    </div>
                </PanelSectionRow>
            )}
            {renderBody()}
        </>
    );
}

type OtherGamesDrillInControlsProps = {
    language: LanguageCode;
    buttonSpacing: ButtonSpacing;
    mouseKeyboardMode: boolean;
    controllerGlyphStyle: ControllerGlyphStyle;
    trackedReady: boolean;
    trackedAchievements: AchievementRow[];
    notesByAchievementId: TrackedNotes;
    sort: TrackedAchievementSort;
    showAButtonModeTracked: boolean;
    trackedAchievementAction: TrackedAchievementAction;
    lastTag: string | null;
    onTrackedAchievementActionChange: (nextValue: TrackedAchievementAction) => void | Promise<void>;
    onSortChange: (nextSort: TrackedAchievementSort) => void | Promise<void>;
};

export function OtherGamesDrillInControls(props: OtherGamesDrillInControlsProps) {
    const {
        language,
        buttonSpacing,
        mouseKeyboardMode,
        controllerGlyphStyle,
        trackedReady,
        trackedAchievements,
        notesByAchievementId,
        sort,
        showAButtonModeTracked,
        trackedAchievementAction,
        lastTag,
        onTrackedAchievementActionChange,
        onSortChange
    } = props;

    const reorderableSize = largestTrackedGroupSize(trackedAchievements, notesByAchievementId);
    const reorderAvailable = sort === "manual" && reorderableSize >= 2;

    function handleAButtonClick() {
        void onTrackedAchievementActionChange(
            nextTrackedAchievementAction(
                trackedAchievementAction,
                sort,
                reorderableSize
            )
        );
    }

    function handleSortClick() {
        void onSortChange(nextTrackedAchievementSort(sort));
    }

    return (
        <>
            {mouseKeyboardMode && showAButtonModeTracked && (
                <LabeledRow
                    focusKey="tracked:drillin:action-mode"
                    label={t(language, "Click")}
                    value={trackedAchievementActionLabel(trackedAchievementAction, language)}
                    onClick={handleAButtonClick}
                    outerStyle={regularButtonSpacingStyle(buttonSpacing)}
                />
            )}
            <LabeledRow
                focusKey="tracked:drillin:sort"
                label={t(language, "Sort")}
                value={trackedReady ? trackedAchievementSortLabel(sort, language) : ""}
                onClick={handleSortClick}
                outerStyle={regularButtonSpacingStyle(buttonSpacing)}
                bottomSeparator={mouseKeyboardMode ? "standard" : "none"}
            />
            {!mouseKeyboardMode && (
                <TrackedButtonHints
                    language={language}
                    style={controllerGlyphStyle}
                    reorderAvailable={reorderAvailable}
                    lastTag={lastTag}
                />
            )}
        </>
    );
}

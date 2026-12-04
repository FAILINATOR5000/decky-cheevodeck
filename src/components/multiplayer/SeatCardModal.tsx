import { DialogButton, Focusable, ModalRoot } from "@decky/ui";
import { useState } from "react";

import { multiplayerDropSeat, multiplayerFriendAddSeat, multiplayerGiveControls } from "../../api";
import { t, type LanguageCode } from "../../locales";
import { logError } from "../../utils/errors";
import { showManagedModal } from "../../utils/modalRegistry";
import { requestRoute } from "../../utils/pendingPanelEntry";
import { modalSize } from "../../utils/scale";
import { modalBodyStyle, warnAmber } from "../../utils/style";
import { retryPeer, setPeerMuted, useVoiceChat } from "../../utils/voiceChat";
import { FocusTarget } from "../ui/FocusTarget";
import { InlineSpinner } from "../ui/InlineSpinner";
import { SnapshotHotkey } from "../ui/SnapshotHotkey";
import { friendError } from "./AddFriendModal";
import { DialogLine, useDialogLine } from "./DialogLine";
import { PicAvatar } from "./PicAvatar";

export type SeatCardOptions = {
    index: number;
    name: string;
    game: string;
    ulid: string;
    avatar: string | undefined;
    relation: "friend" | "incoming" | "accepted" | "outgoing" | "none";
    canDrop: boolean;
    give: "give" | "take" | null;
    friendsOn: boolean;
    openMessages: (() => void) | null;
    voice: boolean;
    land?: "message";
};

function SeatCardModal(props: SeatCardOptions & { language: LanguageCode; close: () => void }) {
    const { language, close } = props;
    const [busy, setBusy] = useState(false);
    const [giving, setGiving] = useState(false);
    const { line, setLine, fail } = useDialogLine(language, { tone: "hint", text: "" });

    async function addFriend() {
        setBusy(true);
        setLine({ tone: "busy", text: t(language, "Sending...") });
        try {
            const asked = await multiplayerFriendAddSeat(props.index, props.ulid);
            if (!asked.ok) {
                fail("Couldn't Send That", friendError(language, asked.error, props.name));
                setBusy(false);
                return;
            }
        }
        catch (e) {
            logError("multiplayerFriendAddSeat", e);
            fail("Couldn't Send That", friendError(language, "unavailable"));
            setBusy(false);
            return;
        }
        close();
    }

    function messages() {
        close();
        props.openMessages?.();
    }

    function viewProfile() {
        requestRoute({ kind: "profile", username: props.name, ulid: props.ulid, backSource: "multiplayer" });
        close();
    }

    async function drop() {
        setBusy(true);
        setLine({ tone: "busy", text: t(language, "Working...") });
        try {
            const dropped = await multiplayerDropSeat(props.index, props.name);
            if (!dropped.ok && dropped.error !== "dropped") {
                fail("Couldn't Change That", friendError(language, dropped.error, props.name));
                setBusy(false);
                return;
            }
        }
        catch (e) {
            logError("multiplayerDropSeat", e);
        }
        close();
    }

    async function giveControls() {
        setBusy(true);
        setGiving(true);
        let given: { ok: boolean; landed?: boolean } = { ok: false };
        try {
            given = await multiplayerGiveControls(props.index);
        }
        catch (e) {
            logError("multiplayerGiveControls", e);
        }
        if (given.ok && given.landed) {
            close();
            return;
        }
        setGiving(false);
        setBusy(false);
        if (!given.ok) {
            fail("Couldn't Change That", friendError(language, "unavailable"));
            return;
        }
        setLine({
            tone: "error",
            text: t(language, "It's taking longer than usual. Either your connection or the guest's connection might be timing out. Try again later.")
        });
    }

    const canAsk = props.friendsOn && Boolean(props.ulid) && (props.relation === "none" || props.relation === "incoming");
    const voice = useVoiceChat();
    const heard = props.voice && voice.on ? voice.seats[props.index] : undefined;
    const inVoice = Boolean(heard?.inVoice);
    const failed = inVoice && Boolean(heard?.failed);
    const [shownRetry, setShownRetry] = useState(false);
    const [shownMute, setShownMute] = useState(false);
    if (failed && !shownRetry) {
        setShownRetry(true);
    }
    if (inVoice && !shownMute) {
        setShownMute(true);
    }
    return (
        <ModalRoot onCancel={close} onEscKeypress={close}>
            <SnapshotHotkey language={language} />
            <div style={{ display: "flex", gap: "12px", alignItems: "center", marginBottom: "8px" }}>
                <PicAvatar uri={props.avatar} name={props.name} size={modalSize(56)} />
                <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
                    <div style={{ fontSize: `${modalSize(20)}px`, fontWeight: 700, overflowWrap: "anywhere" }}>{props.name}</div>
                    {props.game && <div style={modalBodyStyle()}>{props.game}</div>}
                    {props.relation === "incoming" && (
                        <div style={modalBodyStyle()}>{t(language, "Friend request waiting")}</div>
                    )}
                    {props.relation === "outgoing" && (
                        <div style={modalBodyStyle()}>{t(language, "Request sent")}</div>
                    )}
                    {props.relation === "accepted" && (
                        <div style={modalBodyStyle()}>{t(language, "Accepted. Waiting for {{name}}.", { name: props.name })}</div>
                    )}
                </div>
            </div>
            {giving
                ? (
                    <div style={{ marginTop: "8px", minHeight: `${2 * 1.35 * modalSize(12)}px` }}>
                        <InlineSpinner label={t(language, "Working...")} />
                    </div>
                )
                : <DialogLine {...line} />}
            {failed && (
                <div style={{ ...modalBodyStyle(), color: warnAmber, opacity: 1, marginTop: "8px" }}>
                    {t(language, "Voice couldn't connect to {{name}}.", { name: props.name })}
                </div>
            )}
            <Focusable style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "16px" }} flow-children="column">
                {canAsk && (
                    <div data-focus-key="multiplayer:seatcard:add">
                        <DialogButton onClick={() => void addFriend()} disabled={busy}>{t(language, props.relation === "incoming" ? "Accept" : "Add Friend")}</DialogButton>
                    </div>
                )}
                {props.ulid && (
                    <div data-focus-key="multiplayer:seatcard:profile">
                        <DialogButton onClick={viewProfile} disabled={busy}>{t(language, "View Profile")}</DialogButton>
                    </div>
                )}
                {props.openMessages && (
                    <div data-focus-key="multiplayer:seatcard:message">
                        <DialogButton onClick={messages} disabled={busy} autoFocus={props.land === "message" || undefined}>
                            {t(language, "Message Center")}
                        </DialogButton>
                    </div>
                )}
                {(failed || shownRetry) && (
                    <div data-focus-key="multiplayer:seatcard:retry">
                        <DialogButton onClick={() => retryPeer(props.index)} disabled={busy || !failed}>{t(language, "Try Again")}</DialogButton>
                    </div>
                )}
                {(inVoice || shownMute) && (
                    <div data-focus-key="multiplayer:seatcard:mute">
                        <DialogButton onClick={() => setPeerMuted(props.index, !heard?.mutedByMe)} disabled={busy || !inVoice}>
                            {t(language, heard?.mutedByMe ? "Unmute" : "Mute")}
                        </DialogButton>
                    </div>
                )}
                {props.give && (
                    <FocusTarget focusKey="multiplayer:seatcard:give">
                        <DialogButton onClick={() => void giveControls()} disabled={busy}>
                            {t(language, props.give === "take" ? "Take Back My Controls" : "Give My Controls")}
                        </DialogButton>
                    </FocusTarget>
                )}
                {props.canDrop && (
                    <div data-focus-key="multiplayer:seatcard:drop">
                        <DialogButton onClick={() => void drop()} disabled={busy}>{t(language, "Drop")}</DialogButton>
                    </div>
                )}
                <div data-focus-key="multiplayer:seatcard:close">
                    <DialogButton onClick={close}>{t(language, "Close")}</DialogButton>
                </div>
            </Focusable>
        </ModalRoot>
    );
}

export function openSeatCard(language: LanguageCode, options: SeatCardOptions) {
    showManagedModal((close) => <SeatCardModal language={language} {...options} close={close} />);
}

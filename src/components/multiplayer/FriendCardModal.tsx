import { DialogButton, Focusable, ModalRoot, TextField } from "@decky/ui";
import { useEffect, useRef, useState } from "react";

import {
    multiplayerFriendInvite,
    multiplayerFriendJoin,
    multiplayerFriendRemove,
    multiplayerSetVisible
} from "../../api";
import { overrideRecord, topEntryId } from "../../focusRecords";
import { t, type LanguageCode } from "../../locales";
import type { MultiplayerFriend } from "../../types";
import { logError } from "../../utils/errors";
import { rememberMultiplayerPage } from "../../utils/multiplayerChoices";
import { playBackSound } from "../../utils/navSound";
import { requestRoute } from "../../utils/pendingPanelEntry";
import { showManagedModal } from "../../utils/modalRegistry";
import { modalSize } from "../../utils/scale";
import { achievementGreen, modalBodyStyle } from "../../utils/style";
import { SaveOnStart } from "../ui/SaveOnStart";
import { SnapshotHotkey } from "../ui/SnapshotHotkey";
import { friendError, joinError } from "./AddFriendModal";
import { DialogLine, useDialogLine } from "./DialogLine";
import { useJoinAttempt } from "./joinAttempt";
import { NewPill, PicAvatar, friendGame, friendName, friendStatus } from "./PicAvatar";

const PASSWORD_MAX = 32;

type Step = "menu" | "remove" | "password";

export type FriendCardOptions = {
    friend: MultiplayerFriend;
    avatar: string | undefined;
    inRoom: boolean;
    linkUp: boolean;
    hardcore: boolean;
    heirs: string[];
    openMessages: () => void;
    land?: "message";
};

function FriendCardModal(props: FriendCardOptions & { language: LanguageCode; close: () => void }) {
    const { language, friend, close } = props;
    const [step, setStep] = useState<Step>("menu");
    const [leftStep, setLeftStep] = useState<Step | null>(null);
    const [busy, setBusy] = useState(false);
    const { line, setLine, fail } = useDialogLine(language, { tone: "hint", text: "" });
    const [password, setPassword] = useState("");
    const [entryId] = useState(() => topEntryId());
    const fieldRef = useRef<HTMLDivElement | null>(null);
    const joinAttempt = useJoinAttempt();

    useEffect(() => {
        fieldRef.current?.querySelector("input")?.focus();
    }, [step]);

    function messages() {
        close();
        props.openMessages();
    }

    function viewProfile() {
        requestRoute({ kind: "profile", username: friend.name, ulid: friend.ulid, backSource: "multiplayer" });
        close();
    }

    function failed(code: string | undefined) {
        fail("Couldn't Join the Room", friendError(language, code, friendName(friend)));
    }

    async function join() {
        const attempt = joinAttempt.start();
        if (!attempt) {
            return;
        }
        setBusy(true);
        setLine({ tone: "busy", text: t(language, "Joining...") });
        let joined: { ok: boolean; error?: string };
        try {
            await multiplayerSetVisible(true, true);
            joined = await multiplayerFriendJoin(friend.ulid, password, props.hardcore);
        }
        catch (e) {
            logError("multiplayerFriendJoin", e);
            joined = { ok: false, error: "unavailable" };
        }
        if (joinAttempt.settle(attempt, joined)) {
            return;
        }
        if (!joined.ok) {
            setBusy(false);
            if (joined.error === "needs_code" || joined.error === "bad_code") {
                setStep("password");
                if (joined.error === "bad_code") {
                    failed("bad_code");
                }
                else {
                    setLine({ tone: "hint", text: "" });
                }
                return;
            }
            fail("Couldn't Join the Room", joinError(language, joined.error, friendName(friend)));
            return;
        }
        rememberMultiplayerPage("play");
        overrideRecord(entryId, { focusKey: "multiplayer:play", fallbacks: ["multiplayer:leave"], tabPath: ["play"] });
        close();
    }

    async function invite() {
        setBusy(true);
        try {
            const sent = await multiplayerFriendInvite(friend.ulid);
            if (sent.ok) {
                setLine({ tone: "ok", text: t(language, "Invite sent to {{name}}", { name: friendName(friend) }) });
            }
            else {
                fail("Couldn't Send the Invite", friendError(language, sent.error, friendName(friend)));
            }
        }
        catch (e) {
            logError("multiplayerFriendInvite", e);
            fail("Couldn't Send the Invite", friendError(language, "unavailable"));
        }
        setBusy(false);
    }

    async function remove() {
        setBusy(true);
        try {
            const removed = await multiplayerFriendRemove(friend.ulid);
            if (removed.ok && props.heirs.length > 0) {
                overrideRecord(entryId, { focusKey: props.heirs[0], fallbacks: props.heirs.slice(1) });
            }
        }
        catch (e) {
            logError("multiplayerFriendRemove", e);
        }
        close();
    }

    function back() {
        joinAttempt.cancel();
        if (step === "menu") {
            close();
            return;
        }
        setLeftStep(step);
        setStep("menu");
        setLine({ tone: "hint", text: "" });
        setBusy(false);
    }

    function cancelStep() {
        playBackSound();
        back();
    }

    const buttonColumn = { display: "flex", flexDirection: "column" as const, gap: "8px", marginTop: "16px" };
    const gameLine = [
        friendGame(language, friend),
        friend.online && friend.room ? t(language, "Room “{{room}}”", { room: friend.room.name }) : ""
    ].filter(Boolean).join(" · ");
    const header = (
        <div style={{ display: "flex", gap: "12px", alignItems: "center", marginBottom: "8px" }}>
            <PicAvatar uri={props.avatar} name={friend.name} size={modalSize(56)} />
            <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
                <div style={{ fontSize: `${modalSize(20)}px`, fontWeight: 700, overflowWrap: "anywhere" }}>
                    {friendName(friend)}
                </div>
                <div style={{ ...modalBodyStyle(), color: friend.online ? achievementGreen : undefined, opacity: 1 }}>
                    {friendStatus(language, friend)}
                </div>
                {gameLine && <div style={{ ...modalBodyStyle(), overflowWrap: "anywhere" }}>{gameLine}</div>}
                {friend.raFriend && <div style={modalBodyStyle()}>{t(language, "RA friend")}</div>}
            </div>
        </div>
    );
    const dialogLine = <DialogLine {...line} />;

    if (step === "password") {
        return (
            <ModalRoot onCancel={cancelStep} onEscKeypress={cancelStep}>
                <SnapshotHotkey language={language} />
                <SaveOnStart canSave={!busy} label={t(language, "Join")} onSave={() => void join()}>
                    {header}
                    <div ref={fieldRef} data-focus-key="multiplayer:friendcard:password">
                        <TextField
                            label={t(language, "Password")}
                            value={password}
                            type="password"
                            bIsPassword
                            disabled={busy}
                            onChange={(e: any) => {
                                setPassword(String(e?.target?.value ?? "").slice(0, PASSWORD_MAX));
                                setLine({ tone: "hint", text: "" });
                            }}
                        />
                    </div>
                    <Focusable style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "16px" }} flow-children="row">
                        <DialogLine {...line} beside />
                        <div data-focus-key="multiplayer:friendcard:save">
                            <DialogButton onClick={() => void join()} disabled={busy || !password} focusable={Boolean(password) || busy}>
                                {t(language, "Join")}
                            </DialogButton>
                        </div>
                        <div data-focus-key="multiplayer:friendcard:back">
                            <DialogButton onClick={back}>{t(language, "Cancel")}</DialogButton>
                        </div>
                    </Focusable>
                </SaveOnStart>
            </ModalRoot>
        );
    }

    if (step === "remove") {
        return (
            <ModalRoot onCancel={cancelStep} onEscKeypress={cancelStep}>
                <SnapshotHotkey language={language} />
                {header}
                <div style={modalBodyStyle()}>
                    {t(language, "Remove {{name}} from your friends? You leave their list too.", { name: friendName(friend) })}
                </div>
                <Focusable style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "16px" }} flow-children="row">
                    <div data-focus-key="multiplayer:friendcard:confirm">
                        <DialogButton onClick={() => void remove()} disabled={busy}>{t(language, "Remove")}</DialogButton>
                    </div>
                    <div data-focus-key="multiplayer:friendcard:back">
                        <DialogButton onClick={back}>{t(language, "Cancel")}</DialogButton>
                    </div>
                </Focusable>
            </ModalRoot>
        );
    }

    const canJoin = Boolean(friend.online && friend.room) && !props.inRoom;
    const offlineInvite = props.inRoom && props.linkUp && !friend.online && friend.seen > 0;
    return (
        <ModalRoot onCancel={close} onEscKeypress={close}>
            <SnapshotHotkey language={language} />
            {header}
            <Focusable style={buttonColumn} flow-children="column">
                <div data-focus-key="multiplayer:friendcard:profile">
                    <DialogButton onClick={viewProfile} disabled={busy}>{t(language, "View Profile")}</DialogButton>
                </div>
                <div data-focus-key="multiplayer:friendcard:message">
                    <DialogButton onClick={messages} disabled={busy} autoFocus={props.land === "message" || undefined}>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                            {t(language, "Message Center")}
                            {friend.unread > 0 && <NewPill language={language} count={friend.unread} />}
                        </span>
                    </DialogButton>
                </div>
                {props.inRoom && (
                    <div data-focus-key="multiplayer:friendcard:invite">
                        <DialogButton onClick={() => void invite()} disabled={busy || offlineInvite}>{t(language, "Invite to My Room")}</DialogButton>
                    </div>
                )}
                {canJoin && (
                    <div data-focus-key="multiplayer:friendcard:join">
                        <DialogButton onClick={() => void join()} disabled={busy} autoFocus={leftStep === "password" || undefined}>
                            {t(language, "Join Their Room")}
                        </DialogButton>
                    </div>
                )}
                <div data-focus-key="multiplayer:friendcard:remove">
                    <DialogButton onClick={() => setStep("remove")} disabled={busy} autoFocus={leftStep === "remove" || undefined}>
                        {t(language, "Remove")}
                    </DialogButton>
                </div>
                <div data-focus-key="multiplayer:friendcard:close">
                    <DialogButton onClick={close}>{t(language, "Close")}</DialogButton>
                </div>
            </Focusable>
            {offlineInvite && !line.text
                ? <DialogLine tone="hint" text={t(language, "{{name}} is offline. Invites reach online friends only.", { name: friendName(friend) })} />
                : dialogLine}
        </ModalRoot>
    );
}

export function openFriendCard(language: LanguageCode, options: FriendCardOptions) {
    showManagedModal((close) => <FriendCardModal language={language} {...options} close={close} />);
}

import { DialogButton, Focusable, ModalRoot } from "@decky/ui";
import { useState } from "react";

import { multiplayerSetPlayAdapter } from "../../api";
import { t, type LanguageCode } from "../../locales";
import type { MultiplayerAdapter } from "../../types";
import { logError } from "../../utils/errors";
import { showManagedModal } from "../../utils/modalRegistry";
import { modalSize } from "../../utils/scale";
import { achievementGreen, modalBodyStyle } from "../../utils/style";
import { FocusableItem } from "../ui/FocusableItem";
import { FocusTarget } from "../ui/FocusTarget";
import { HeadingStop } from "../ui/HeadingStop";
import { SnapshotHotkey } from "../ui/SnapshotHotkey";

const AUTO_LABELS: Record<string, string> = {
    team: "Multiplayer Adapter: Auto (Team Player with 3 or more controllers)",
    "4way": "Multiplayer Adapter: Auto (4-Way Play with 3 or more controllers)",
    port1: "Multitap: Auto (Port 1 with 3 or more controllers)",
    port2: "Multitap: Auto (Port 2 with 3 or more controllers)",
    on: "Multitap: Auto (On with 3 or more controllers)"
};

const CHOICE_LABELS: Record<string, string> = {
    team: "Multiplayer Adapter: Team Player",
    "4way": "Multiplayer Adapter: 4-Way Play",
    port1: "Multitap: Port 1",
    port2: "Multitap: Port 2"
};

type ControlsProps = {
    language: LanguageCode;
    gameId: number;
    title: string;
    choices: MultiplayerAdapter[];
    tapAuto: string;
    chosen: MultiplayerAdapter;
    onSaved: (chosen: MultiplayerAdapter) => void;
    close: () => void;
};

function ControlsModal(props: ControlsProps) {
    const { language, gameId, title, choices, tapAuto, onSaved, close } = props;
    const [chosen, setChosen] = useState(props.chosen);
    const genesis = choices.includes("team");

    function label(choice: MultiplayerAdapter) {
        if (choice === "auto" && tapAuto) {
            return AUTO_LABELS[tapAuto] ?? AUTO_LABELS.on;
        }
        if (choice === "auto") {
            return genesis ? "Multiplayer Adapter: Auto (Off)" : "Multitap: Auto (Off)";
        }
        if (choice === "off") {
            return genesis ? "Multiplayer Adapter: Off" : "Multitap: Off";
        }
        return CHOICE_LABELS[choice];
    }

    function choose(choice: MultiplayerAdapter) {
        if (choice === chosen) {
            return;
        }
        multiplayerSetPlayAdapter(gameId, choice)
            .then((saved) => {
                if (saved.ok) {
                    setChosen(choice);
                    onSaved(choice);
                }
            })
            .catch((e) => logError("controls: couldn't save the game's Play adapter", e));
    }

    return (
        <ModalRoot onCancel={close} onEscKeypress={close}>
            <SnapshotHotkey language={language} />
            <div style={{ display: "flex", flexDirection: "column", gap: "8px", minWidth: 0 }}>
                <HeadingStop focusKey="controls:title" autoFocus style={{ fontSize: `${modalSize(20)}px`, fontWeight: 700 }}>
                    {t(language, "Controls")}
                </HeadingStop>
                <div style={{ ...modalBodyStyle(), overflowWrap: "anywhere" }}>{title}</div>
                <div style={modalBodyStyle()}>{t(language, "This choice is for launching games via the Play button only. When hosting a room for a game, it has its own options.")}</div>
                {choices.map((choice) => (
                    <FocusableItem
                        key={choice}
                        focusKey={`controls:choice:${choice}`}
                        outerStyle={{ width: "100%", minWidth: 0 }}
                        onClick={() => choose(choice)}
                        bottomSeparator="none"
                    >
                        <div style={{ width: "100%", display: "flex", alignItems: "center", gap: "12px", textAlign: "left" }}>
                            <span style={{ flex: 1, minWidth: 0, fontWeight: choice === chosen ? 700 : 500 }}>{t(language, label(choice))}</span>
                            {choice === chosen && <span style={{ color: achievementGreen, flexShrink: 0 }}>{"✔"}</span>}
                        </div>
                    </FocusableItem>
                ))}
                <Focusable flow-children="row" style={{ display: "flex", marginTop: "6px" }}>
                    <FocusTarget focusKey="controls:close" style={{ display: "flex", flex: 1, minWidth: 0 }}>
                        <DialogButton onClick={close} style={{ width: "100%" }}>{t(language, "Close")}</DialogButton>
                    </FocusTarget>
                </Focusable>
            </div>
        </ModalRoot>
    );
}

export function showControls(options: Omit<ControlsProps, "close">) {
    showManagedModal((close) => <ControlsModal {...options} close={close} />);
}

import { DialogButton, Focusable, ModalRoot, TextField } from "@decky/ui";
import { useRef, useState } from "react";

import { t, type LanguageCode } from "../../locales";
import { showManagedModal } from "../../utils/modalRegistry";
import { modalSize } from "../../utils/scale";
import { ErrorText } from "../ui/ErrorText";
import { MultilineField } from "../ui/MultilineField";
import { SaveOnStart } from "../ui/SaveOnStart";
import { SnapshotHotkey } from "../ui/SnapshotHotkey";

const TEXT_MAX = 200;

type GameInfoEditProps = {
    language: LanguageCode;
    label: string;
    initial: string;
    multiline: boolean;
    onSave: (text: string) => Promise<boolean>;
};

function GameInfoEditModal(props: GameInfoEditProps & { close: () => void }) {
    const { language, label, initial, multiline, onSave, close } = props;
    const [text, setText] = useState(initial);
    const [saving, setSaving] = useState(false);
    const [failed, setFailed] = useState(false);
    const doneRef = useRef(false);

    const canSave = text.trim() !== initial.trim() && !saving;

    async function submit() {
        if (!canSave) {
            return;
        }
        setSaving(true);
        const saved = await onSave(text.trim());
        if (doneRef.current) {
            return;
        }
        setSaving(false);
        if (saved) {
            cancel();
            return;
        }
        setFailed(true);
    }

    function edit(next: string) {
        setText(multiline ? next : next.slice(0, TEXT_MAX));
        setFailed(false);
    }

    function cancel() {
        doneRef.current = true;
        close();
    }

    return (
        <ModalRoot onCancel={cancel} onEscKeypress={cancel}>
            <SnapshotHotkey language={language} />
            <SaveOnStart canSave={canSave} label={t(language, "Save")} onSave={() => void submit()}>
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                    <div style={{ fontSize: `${modalSize(18)}px`, fontWeight: 700 }}>{label}</div>
                    {multiline ? <MultilineField value={text} onChange={edit} /> : (
                        <TextField value={text} onChange={(e: { target: { value: string } }) => edit(e.target.value)} />
                    )}
                    {failed && <ErrorText modal>{t(language, "Couldn't save")}</ErrorText>}
                    <Focusable flow-children="row" style={{ display: "flex", gap: "8px" }}>
                        <DialogButton onClick={() => void submit()} disabled={!canSave}>
                            {t(language, "Save")}
                        </DialogButton>
                        <DialogButton onClick={cancel}>
                            {t(language, "Cancel")}
                        </DialogButton>
                    </Focusable>
                </div>
            </SaveOnStart>
        </ModalRoot>
    );
}

export function showGameInfoEdit(options: GameInfoEditProps) {
    showManagedModal((close) => <GameInfoEditModal {...options} close={close} />);
}

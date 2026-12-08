import { DialogButton, Focusable, ModalRoot, TextField } from "@decky/ui";
import { useRef, useState } from "react";

import { t, type LanguageCode } from "../../locales";
import type { GameCollectionsResponse } from "../../types";
import { COLLECTION_NAME_MAX } from "../../utils/gameCollections";
import { modalSize } from "../../utils/scale";
import { FADE_IN_KEYFRAMES } from "../../utils/style";
import { ErrorText } from "../ui/ErrorText";
import { SaveOnStart } from "../ui/SaveOnStart";
import { SnapshotHotkey } from "../ui/SnapshotHotkey";

type CollectionNameModalProps = {
    language: LanguageCode;
    initialName?: string;
    onSubmit: (name: string) => Promise<GameCollectionsResponse>;
    close: () => void;
};

export function CollectionNameModal(props: CollectionNameModalProps) {
    const { language, initialName, onSubmit, close } = props;
    const [name, setName] = useState(initialName ?? "");
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const doneRef = useRef(false);

    const canSave = name.trim().length > 0 && !saving;

    async function submit() {
        if (!canSave) {
            return;
        }
        setSaving(true);
        const result = await onSubmit(name.trim());
        if (doneRef.current) {
            return;
        }
        setSaving(false);
        if (result.ok) {
            doneRef.current = true;
            close();
            return;
        }
        setError(result.error === "duplicate"
            ? t(language, "You already have a collection with that name.")
            : t(language, "Couldn't save your collections."));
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
                    <style>{FADE_IN_KEYFRAMES}</style>
                    <div style={{ fontSize: `${modalSize(18)}px`, fontWeight: 700 }}>
                        {initialName ? t(language, "Rename Collection") : t(language, "New Collection")}
                    </div>
                    <TextField
                        value={name}
                        onChange={(e: { target: { value: string } }) => {
                            setName(e.target.value.slice(0, COLLECTION_NAME_MAX));
                            setError("");
                        }}
                    />
                    {error && <ErrorText modal>{error}</ErrorText>}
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

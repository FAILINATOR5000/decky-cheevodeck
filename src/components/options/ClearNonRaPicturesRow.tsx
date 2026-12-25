import { useEffect, useState } from "react";

import { clearNonRaPictures, nonRaPicturesHeld } from "../../api";
import { t, type LanguageCode } from "../../locales";
import type { ButtonSpacing } from "../../types";
import { logError } from "../../utils/errors";
import { OptionConfirm, type WindowRowProps } from "./OptionRows";

type ClearNonRaPicturesRowProps = WindowRowProps & {
    language: LanguageCode;
    buttonSpacing: ButtonSpacing;
    disabled: boolean;
};

export function ClearNonRaPicturesRow(props: ClearNonRaPicturesRowProps) {
    const { language, disabled, ...row } = props;
    const [held, setHeld] = useState(false);

    useEffect(() => {
        let alive = true;
        nonRaPicturesHeld()
            .then((answer) => {
                if (alive) {
                    setHeld(answer.held);
                }
            })
            .catch((e) => logError("options: couldn't ask whether non-RA games have images", e));
        return () => {
            alive = false;
        };
    }, []);

    async function clearAll() {
        try {
            const answer = await clearNonRaPictures();
            setHeld(answer.held);
        }
        catch (e) {
            logError("options: couldn't clear the non-RA games' images", e);
        }
    }

    return (
        <OptionConfirm
            {...row}
            idleLabel={t(language, "Clear Non-RA Game Images")}
            armedLabel={t(language, "Press again to confirm")}
            onConfirm={clearAll}
            disabled={disabled || !held}
            help={t(language, "help_clear_non_ra_game_images")}
        />
    );
}

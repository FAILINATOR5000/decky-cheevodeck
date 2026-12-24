import type { CSSProperties } from "react";
import { t, type LanguageCode } from "../../locales";

export function NonRaTag(props: {
    language: LanguageCode;
    fontSize: number;
    style?: CSSProperties;
}) {
    return (
        <div style={{ display: "flex", ...props.style }}>
            <div
                style={{
                    display: "inline-flex",
                    alignItems: "center",
                    fontSize: `${props.fontSize}px`,
                    lineHeight: 1,
                    fontWeight: 800,
                    padding: "2px 6px",
                    borderRadius: "8px",
                    background: "color-mix(in srgb, currentColor 10%, transparent)",
                    border: "1px solid color-mix(in srgb, currentColor 28%, transparent)"
                }}
            >
                {t(props.language, "Non-RA")}
            </div>
        </div>
    );
}

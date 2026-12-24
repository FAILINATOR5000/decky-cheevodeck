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
                    background: "rgba(255, 255, 255, 0.10)",
                    border: "1px solid rgba(255, 255, 255, 0.28)",
                    color: "rgba(255, 255, 255, 0.78)"
                }}
            >
                {t(props.language, "Non-RA")}
            </div>
        </div>
    );
}

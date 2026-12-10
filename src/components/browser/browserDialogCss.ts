export const BROWSER_MODAL_CSS = `
.cd-browser-dialog.DialogContent, .cd-browser-dialog {
    width: min(94vw, 1100px);
    padding: 0;
    border-color: #4a4f58;
}
.cd-browser-dialog.DialogContent.cd-browser-expanded, .cd-browser-dialog.cd-browser-expanded {
    width: 100vw;
}
*:has(> .cd-browser-dialog.cd-browser-expanded) {
    padding: 0 !important;
}
.cd-browser-dialog.cd-browser-expanded {
    flex: 1 1 auto;
    min-height: 0;
}
*:has(> .cd-browser-dialog.cd-browser-fullscreen) {
    position: absolute !important;
    top: 0 !important;
    bottom: 0 !important;
    left: 0 !important;
    right: 0 !important;
    width: auto !important;
    height: auto !important;
    max-height: none !important;
}
.cd-browser-dialog.cd-browser-fullscreen {
    border: none !important;
}
.FullModalOverlay:has(.cd-browser-fullscreen) ~ .GamepadMode,
*:has(> .FullModalOverlay .cd-browser-fullscreen) + *:not(:has([class*="Layout_"])) {
    visibility: hidden !important;
}
.cd-browser-expanded .cd-browser-outer {
    flex: 1 1 auto;
    min-height: 0;
}
.cd-browser-dialog .DialogContent_InnerWidth {
    padding: 0;
    width: 100%;
    max-width: none;
}
.cd-browser-outer {
    display: flex;
    flex-direction: column;
    width: 100%;
}
.cd-browser-stage {
    position: relative;
    display: flex;
    flex: 1 1 auto;
    min-height: 0;
    width: 100%;
    box-sizing: border-box;
    padding: 0 4px 4px;
    overflow: clip;
}
.cd-browser-scroll {
    scrollbar-width: none;
}
.cd-browser-scroll::-webkit-scrollbar {
    display: none;
}
.cd-browser-overlay {
    position: absolute;
    inset: 0;
    display: flex;
    min-width: 0;
    overflow: hidden;
    z-index: 1;
}
.cd-browser-container {
    display: flex;
    flex: 1 1 auto;
    min-height: 0;
    width: 100%;
}
.cd-browser-container > * {
    display: flex;
    flex: 1 1 auto;
    min-height: 0;
    width: 100%;
}
.cd-browser-view {
    flex: 1 1 auto;
    min-height: 0;
    width: 100%;
    height: var(--cd-view-hold, auto);
}
`;

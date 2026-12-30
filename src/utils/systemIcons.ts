const SWITCH_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
<path d="M7 9v14H5a3 3 0 0 1-3-3v-8a3 3 0 0 1 3-3z" fill="#8b949e"/>
<path d="M25 9h2a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-2z" fill="#8b949e"/>
<rect x="7" y="9" width="18" height="14" fill="#30363d"/>
<rect x="8.2" y="10.6" width="15.6" height="10.8" rx=".5" fill="#79b8e8"/>
<g fill="#f0f3f6">
<circle cx="4.5" cy="12.6" r="1.4"/><circle cx="27.5" cy="18.2" r="1.4"/>
<circle cx="4.5" cy="16.6" r=".6"/><circle cx="4.5" cy="19.2" r=".6"/><circle cx="3.2" cy="17.9" r=".6"/><circle cx="5.8" cy="17.9" r=".6"/>
<circle cx="27.5" cy="11.3" r=".6"/><circle cx="27.5" cy="13.9" r=".6"/><circle cx="26.2" cy="12.6" r=".6"/><circle cx="28.8" cy="12.6" r=".6"/>
</g>
</svg>`;

export const OWN_SYSTEM_ICONS: Record<number, string> = {
    901: `data:image/svg+xml,${encodeURIComponent(SWITCH_SVG)}`
};

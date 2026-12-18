declare module "@decky/api" {
    export function callable<TArgs extends any[], TReturn>(name: string): (...args: TArgs) => Promise<TReturn>;
    const definePlugin: any;
    export { definePlugin };

    export function addEventListener<T extends (...args: any[]) => void>(
        event: string,
        callback: T
    ): T;

    export function removeEventListener(
        event: string,
        callback: (...args: any[]) => void
    ): void;

    export const toaster: {
        toast: (toast: {
            title?: string;
            body?: string;
            duration?: number;
        }) => { dismiss: () => void };
    };

    export function executeInTab(
        tab: string,
        runAsync: boolean,
        code: string
    ): Promise<{ success: boolean; result: any }>;

    export function fetchNoCors(input: string, init?: any): Promise<Response>;

    export const enum FileSelectionType {
        FILE = 0,
        FOLDER = 1,
    }

    export type FilePickerRes = {
        path: string;
        realpath: string;
    };

    export function openFilePicker(
        select: FileSelectionType,
        startPath: string,
        includeFiles?: boolean,
        includeFolders?: boolean,
        filter?: RegExp | ((file: any) => boolean),
        extensions?: string[],
        showHiddenFiles?: boolean,
        allowAllFiles?: boolean,
        max?: number
    ): Promise<FilePickerRes>;

    export type RoutePatch = (route: any) => any;

    export const routerHook: {
        addPatch(path: string, patch: RoutePatch): RoutePatch;
        removePatch(path: string, patch: RoutePatch): void;
        addGlobalComponent(name: string, component: () => any): void;
        removeGlobalComponent(name: string): void;
    };
}
declare module "@decky/ui" {
    type NoDomFocusEvents = {
        onGamepadFocus?: (evt: CustomEvent) => void;
        onGamepadBlur?: () => void;
        onGamepadDirection?: (evt: { detail?: { button?: number } }) => boolean | void;
        onFocus?: never;
        onBlur?: never;
        [prop: string]: any;
    };

    export const findModuleExport: (filter: (e: any) => boolean, minExports?: number) => any;
    export const getGamepadNavigationTrees: () => any[] | undefined;
    export const ButtonItem: (props: NoDomFocusEvents) => any;
    export const ConfirmModal: any;
    export const DialogButton: (props: NoDomFocusEvents) => any;
    export const Focusable: (props: NoDomFocusEvents) => any;
    export const ModalRoot: any;
    export const PanelSection: any;
    export const PanelSectionRow: any;
    export const ScrollPanelGroup: any;

    export const SliderField: (props: {
        label?: string;
        description?: import("react").ReactNode;
        value: number;
        min?: number;
        max?: number;
        step?: number;
        notchCount?: number;
        notchLabels?: { notchIndex: number; label: string }[];
        notchTicksVisible?: boolean;
        layout?: "inline" | "below";
        showValue?: boolean;
        valueSuffix?: string;
        bottomSeparator?: "standard" | "thick" | "none";
        disabled?: boolean;
        onChange?: (value: number) => void;
    }) => JSX.Element;

    export const ToggleField: (props: {
        label?: import("react").ReactNode;
        description?: import("react").ReactNode;
        checked: boolean;
        disabled?: boolean;
        bottomSeparator?: "standard" | "thick" | "none";
        highlightOnFocus?: boolean;
        controlled?: boolean;
        onChange?: (checked: boolean) => void;
        onGamepadFocus?: () => void;
        onGamepadDirection?: (evt: { detail?: { button?: number } }) => boolean | void;
    }) => JSX.Element;

    export const Field: (props: {
        label?: import("react").ReactNode;
        description?: import("react").ReactNode;
        children?: import("react").ReactNode;
        childrenLayout?: "below" | "inline";
        childrenContainerWidth?: "min" | "max" | "fixed";
        padding?: "none" | "standard" | "compact";
        bottomSeparator?: "standard" | "thick" | "none";
        highlightOnFocus?: boolean;
        focusable?: boolean;
        disabled?: boolean;
        onActivate?: (e: any) => void;
        onGamepadFocus?: () => void;
        onGamepadBlur?: () => void;
    }) => JSX.Element;

    export const TextField: any;
    export const quickAccessMenuClasses: any;
    export const quickAccessControlsClasses: Partial<Record<"PanelSection" | "PanelSectionTitle" | "Text", string>> | undefined;
    export const showModal: any;

    export const afterPatch: (
        object: any,
        property: string,
        handler: (args: any[], ret: any) => any
    ) => { unpatch: () => void };

    export const createReactTreePatcher: (
        steps: ((node: any) => any)[],
        handler: (args: any[], ret?: any) => any
    ) => (args: any[], ret?: any) => any;

    export const findInReactTree: (node: any, filter: (element: any) => boolean) => any;

    export const appDetailsClasses: { InnerContainer: string };

    export const Router: {
        MainRunningApp?: { appid: string; display_name?: string };
    };

}
declare const appStore: {
    GetAppOverviewByAppID(appId: number): { gameid: string; display_name?: string } | null;
    [key: string]: any;
};

declare const appDetailsStore: {
    GetAppDetails(appId: number): SteamAppDetails | null;
    [key: string]: any;
};

declare module "react-icons/fa" {
    export const FaTrophy: any;
    export const FaWifi: any;
    export const FaDoorOpen: any;
    export const FaSignInAlt: any;
    export const FaSignOutAlt: any;
    export const FaThumbtack: any;
    export const FaList: any;
    export const FaTag: any;
    export const FaHistory: any;
    export const FaSyncAlt: any;
    export const FaShieldAlt: any;
    export const FaRedoAlt: any;
    export const FaHandPaper: any;
    export const FaUnlock: any;
    export const FaLock: any;
    export const FaRegCalendar: any;
    export const FaCalculator: any;
    export const FaClipboardCheck: any;
    export const FaClock: any;
    export const FaCompressArrowsAlt: any;
    export const FaExpandAlt: any;
    export const FaExchangeAlt: any;
    export const FaFileAlt: any;
    export const FaGamepad: any;
    export const FaLifeRing: any;
    export const FaBolt: any;
    export const FaUserFriends: any;
    export const FaNetworkWired: any;
    export const FaHdd: any;
    export const FaSdCard: any;
    export const FaFolder: any;
    export const FaFile: any;
    export const FaFileArchive: any;
    export const FaCompactDisc: any;
    export const FaImage: any;
    export const FaMusic: any;
    export const FaVideo: any;
    export const FaArrowUp: any;
    export const FaArrowLeft: any;
    export const FaArrowRight: any;
    export const FaPlus: any;
    export const FaTimes: any;
    export const FaStar: any;
    export const FaStop: any;
    export const FaRegStar: any;
    export const FaBars: any;
    export const FaWindowMaximize: any;
    export const FaWindowMinimize: any;
    export const FaWindowRestore: any;
    export const FaTrash: any;
    export const FaSearch: any;
    export const FaChevronUp: any;
    export const FaChevronDown: any;
    export const FaGlobe: any;
    export const FaMinus: any;
    export const FaChevronLeft: any;
    export const FaChevronRight: any;
    export const FaRegQuestionCircle: any;
    export const FaCheck: any;
    export const FaCheckCircle: any;
    export const FaExclamationCircle: any;
    export const FaTimesCircle: any;
    export const FaRegCircle: any;
    export const FaFolderPlus: any;
    export const FaPen: any;
    export const FaPause: any;
    export const FaPlay: any;
    export const FaRedo: any;
    export const FaEye: any;
    export const FaEyeSlash: any;
    export const FaMicrophone: any;
    export const FaMicrophoneSlash: any;
    export const FaVolumeMute: any;
    export const FaVolumeUp: any;
    export const FaVoteYea: any;
    export const FaChessBoard: any;
    export const FaBroadcastTower: any;
    export const FaArrowDown: any;
    export const FaInfoCircle: any;
    export const FaBatteryFull: any;
    export const FaBatteryThreeQuarters: any;
    export const FaBatteryHalf: any;
    export const FaBatteryQuarter: any;
    export const FaBatteryEmpty: any;
    export const FaUsers: any;
}

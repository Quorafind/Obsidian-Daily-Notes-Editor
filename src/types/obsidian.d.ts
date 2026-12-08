import type {
    WorkspaceContainer,
    WorkspaceItem,
    WorkspaceSplit,
} from "obsidian";

declare global {
    interface Window {
        activeWindow: Window;
        activeDocument: Document;
    }
}

export interface EmbeddedEditorHandle {
    focus(): void;
    hasFocus(): boolean;
    cm?: {
        dom?: HTMLElement & { innerHeight?: number };
        requestMeasure?: () => void;
    };
}

declare module "obsidian" {
    interface WorkspaceParent {
        replaceChild(
            index: number,
            child: WorkspaceItem,
            resize?: boolean
        ): void;

        containerEl: HTMLElement;
        children: WorkspaceItem[];
    }

    interface WorkspaceTabs {
        children: WorkspaceLeaf[];
    }

    interface WorkspaceLeaf {
        containerEl: HTMLDivElement;
        parentLeaf?: WorkspaceLeaf;
        activeTime?: number;
        pinned?: boolean;
        height: number;
    }

    interface Workspace {
        iterateLeaves(
            callback: (item: WorkspaceLeaf) => boolean | void,
            item: WorkspaceItem | WorkspaceItem[]
        ): boolean;

        iterateLeaves(
            item: WorkspaceItem | WorkspaceItem[],
            callback: (item: WorkspaceLeaf) => boolean | void
        ): boolean;

        onLayoutChange(): void; // tell Obsidian leaves have been added/removed/etc.

        floatingSplit?: WorkspaceSplit & {
            children: WorkspaceContainer[];
        };
    }

    interface Vault {
        getConfig?(key: string): unknown;
    }

    interface View {
        contentEl: HTMLElement;
        titleEl: HTMLElement;
        editMode?: {
            editor?: EmbeddedEditorHandle;
        } & Partial<View>;
    }

    enum PopoverState {
        Showing,
        Shown,
        Hiding,
        Hidden,
    }

    interface HoverPopover {
        parent: {
            DailyNoteEditor?: HoverPopover | null;
            hoverPopover?: HoverPopover | null;
            containerEl?: HTMLElement;
            view?: View;
            dom?: HTMLElement;
        } | null;
        targetEl: HTMLElement;
        hoverEl: HTMLElement;

        hide(): void;

        show(): void;

        shouldShowSelf(): boolean;

        timer: number;
        waitTime: number;

        shouldShow(): boolean;

        transition(): void;
    }
}

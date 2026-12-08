import {
    Constructor,
    MarkdownView,
    Plugin,
    View,
    Workspace,
    WorkspaceLeaf,
    moment,
    TFolder,
} from "obsidian";

import { around } from "monkey-around";
import { isDailyNoteLeaf } from "./leafView";
import "./style/index.css";
import {
    DailyNoteSettings,
    DailyNoteSettingTab,
    DEFAULT_SETTINGS,
} from "./dailyNoteSettings";
import { TimeField } from "./types/time";
import {
    getAllDailyNotes,
    getDailyNote,
    createDailyNote,
} from "obsidian-daily-notes-interface";
import { createUpDownNavigationExtension } from "./component/UpAndDownNavigate";
import {
    DAILY_NOTE_VIEW_TYPE,
    HOVER_LINK_SOURCE,
    DailyNoteView,
} from "./dailyNoteView";

export default class DailyNoteViewPlugin extends Plugin {
    private lastCheckedDay: string;

    declare settings: DailyNoteSettings;

    async onload() {
        this.addSettingTab(new DailyNoteSettingTab(this.app, this));
        await this.loadSettings();
        this.patchWorkspace();
        this.patchWorkspaceLeaf();

        this.lastCheckedDay = moment().format("YYYY-MM-DD");

        // Register the up and down navigation extension
        if (this.settings.useArrowUpOrDownToNavigate) {
            this.registerEditorExtension([
                createUpDownNavigationExtension({
                    app: this.app,
                    plugin: this,
                }),
                // setActiveEditorExt({ app: this.app, plugin: this }),
            ]);
        }

        this.registerView(
            DAILY_NOTE_VIEW_TYPE,
            (leaf: WorkspaceLeaf) => new DailyNoteView(leaf, this)
        );

        // Allow the daily note titles to trigger the core Page Preview plugin
        // (and plugins like Hover Editor that hook into it)
        this.registerHoverLinkSource(HOVER_LINK_SOURCE, {
            display: "Daily Notes Editor",
            defaultMod: false,
        });

        this.addRibbonIcon(
            "calendar-range",
            "Open Daily Note Editor",
            () => {
                void this.openDailyNoteEditor();
            }
        );
        this.addCommand({
            id: "open-daily-note-editor",
            name: "Open Daily Note Editor",
            callback: () => {
                void this.openDailyNoteEditor();
            },
        });

        this.initCssRules();

        // Mobile: keep tab groups that hold a Daily Notes view visible (see index.css)
        this.registerEvent(
            this.app.workspace.on("layout-change", () =>
                this.syncDailyNoteTabsClass()
            )
        );

        // Create daily note and/or open the Daily Notes Editor on startup if enabled
        this.app.workspace.onLayoutReady(() => {
            this.syncDailyNoteTabsClass();
            void (async () => {
                if (this.settings.autoCreateDailyNote) {
                    await this.ensureTodaysDailyNoteExists();
                }
                if (this.settings.createAndOpenOnStartup) {
                    if (
                        this.app.workspace.getLeavesOfType(DAILY_NOTE_VIEW_TYPE)
                            .length > 0
                    )
                        return;
                    await this.openDailyNoteEditor();
                }
            })();
        });

        // Also check periodically (every 15 minutes) for day changes
        this.registerInterval(
            window.setInterval(() => {
                void this.checkDayChange();
            }, 1000 * 60 * 15)
        );

        this.registerEvent(
            this.app.workspace.on("file-menu", (menu, file) => {
                if (file instanceof TFolder) {
                    menu.addItem((item) => {
                        item.setIcon("calendar-range");
                        item.setTitle("Open daily notes for this folder");
                        item.onClick(() => {
                            void this.openFolderView(file.path);
                        });
                    });
                }
            })
        );
    }

    // Recompute from scratch so closed or moved views never leave a stale class
    // ponytail: activeDocument only; fine because the CSS targets phones, which have no popout windows
    syncDailyNoteTabsClass() {
        activeDocument
            .querySelectorAll(".dn-has-daily-note-view")
            .forEach((el) => el.removeClass("dn-has-daily-note-view"));
        for (const leaf of this.app.workspace.getLeavesOfType(
            DAILY_NOTE_VIEW_TYPE
        )) {
            leaf.containerEl
                .closest(".workspace-tabs")
                ?.addClass("dn-has-daily-note-view");
        }
    }

    onunload() {
        activeDocument.body.toggleClass("daily-notes-hide-frontmatter", false);
        activeDocument.body.toggleClass("daily-notes-hide-backlinks", false);
    }

    async openDailyNoteEditor() {
        const workspace = this.app.workspace;
        const leaf = workspace.getLeaf(true);
        await leaf.setViewState({ type: DAILY_NOTE_VIEW_TYPE });
        await workspace.revealLeaf(leaf);
    }

    async openFolderView(folderPath: string, timeField: TimeField = "mtime") {
        const workspace = this.app.workspace;
        const leaf = workspace.getLeaf(true);
        await leaf.setViewState({ type: DAILY_NOTE_VIEW_TYPE });

        // Get the view and set the selection mode to folder
        const view = leaf.view as DailyNoteView;
        view.setSelectionMode("folder", folderPath);
        view.setTimeField(timeField);

        await workspace.revealLeaf(leaf);
    }

    async ensureTodaysDailyNoteExists() {
        try {
            const currentDate = moment();
            const allDailyNotes = getAllDailyNotes();
            const currentDailyNote = getDailyNote(currentDate, allDailyNotes);

            if (!currentDailyNote) {
                await createDailyNote(currentDate);
            }
        } catch (error) {
            console.error("Failed to create daily note:", error);
        }
    }

    initCssRules() {
        activeDocument.body.toggleClass(
            "daily-notes-hide-frontmatter",
            this.settings.hideFrontmatter
        );
        activeDocument.body.toggleClass(
            "daily-notes-hide-backlinks",
            this.settings.hideBacklinks
        );
    }

    patchWorkspace() {
        const uninstaller = around(Workspace.prototype, {
            getActiveViewOfType: (
                next: <T extends View>(type: Constructor<T>) => T | null
            ) =>
                function <T extends View>(
                    this: Workspace,
                    t: Constructor<T> & { VIEW_TYPE?: string }
                ): T | null {
                    const result = next.call(this, t);
                    if (!result) {
                        if (t?.VIEW_TYPE === "markdown") {
                            const activeLeaf = this.activeLeaf;
                            if (activeLeaf?.view instanceof DailyNoteView) {
                                return (activeLeaf.view.editMode ??
                                    null) as T | null;
                            } else {
                                return result;
                            }
                        }
                    }
                    return result;
                },
            setActiveLeaf(next) {
                return function (
                    this: Workspace,
                    e: WorkspaceLeaf,
                    ...args:
                        | [params?: { focus?: boolean }]
                        | [pushHistory: boolean, focus: boolean]
                ) {
                    const callNext = next as (
                        this: Workspace,
                        leaf: WorkspaceLeaf,
                        ...rest: typeof args
                    ) => void;
                    if (e.parentLeaf) {
                        e.parentLeaf.activeTime = Date.now();

                        callNext.call(this, e.parentLeaf, ...args);
                        if (e.view instanceof MarkdownView && e.view.editMode) {
                            // No-op on 1.14+ (setter ignores MarkdownView; the getter
                            // falls back to getActiveViewOfType); kept for older versions
                            this.activeEditor = e.view;
                            e.parentLeaf.view.editMode = e.view;
                        }
                        return;
                    }
                    return callNext.call(this, e, ...args);
                };
            },
        });
        this.register(uninstaller);
    }

    // Used for patch workspaceleaf pinned behaviors
    patchWorkspaceLeaf() {
        this.register(
            around(WorkspaceLeaf.prototype, {
                getRoot(old) {
                    return function () {
                        const top = old.call(this);
                        return top?.getRoot === this.getRoot
                            ? top
                            : top?.getRoot();
                    };
                },
                setPinned(old) {
                    return function (pinned: boolean) {
                        old.call(this, pinned);
                        if (isDailyNoteLeaf(this) && !pinned)
                            this.setPinned(true);
                    };
                },
            })
        );
    }

    public async loadSettings() {
        const data = await this.loadData();
        this.settings = Object.assign({}, DEFAULT_SETTINGS, data);
        // Migrate: createAndOpenOnStartup used to also auto-create the daily note
        if (data?.autoCreateDailyNote === undefined && data?.createAndOpenOnStartup) {
            this.settings.autoCreateDailyNote = true;
        }
    }

    async saveSettings() {
        await this.saveData(this.settings);
    }

    private async checkDayChange(): Promise<void> {
        const currentDay = moment().format("YYYY-MM-DD");

        if (currentDay !== this.lastCheckedDay) {
            this.lastCheckedDay = currentDay;

            if (this.settings.autoCreateDailyNote) {
                await this.ensureTodaysDailyNoteExists();
            }

            const dailyNoteLeaves =
                this.app.workspace.getLeavesOfType(DAILY_NOTE_VIEW_TYPE);
            if (dailyNoteLeaves.length > 0) {
                for (const leaf of dailyNoteLeaves) {
                    const view = leaf.view as DailyNoteView;
                    if (view) {
                        view.refreshForNewDay();
                    }
                }
            }
        }
    }
}

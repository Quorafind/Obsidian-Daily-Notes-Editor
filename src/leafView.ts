// Original code from https://github.com/nothingislost/obsidian-hover-editor/blob/9ec3449be9ab3433dc46c4c3acfde1da72ff0261/src/popover.ts
// You can use this file as a basic leaf view create method in anywhere
// Please rememeber if you want to use this file, you should patch the obsidian.d.ts file
// And also monkey around the Obsidian original method.
import {
    App,
    Component,
    HoverPopover,
    PopoverState,
    View,
    Workspace,
    WorkspaceLeaf,
    WorkspaceSplit,
    WorkspaceTabs,
} from "obsidian";

import type DailyNoteViewPlugin from "./dailyNoteViewIndex";


export interface DailyNoteEditorParent {
    hoverPopover: DailyNoteEditor | null;
    containerEl?: HTMLElement;
    view?: View;
    dom?: HTMLElement;
}

const popovers = new WeakMap<Element, DailyNoteEditor>();
type ConstructableWorkspaceSplit = new (ws: Workspace, dir: "horizontal" | "vertical") => WorkspaceSplit;

export function isDailyNoteLeaf(leaf: WorkspaceLeaf) {
    // Work around missing enhance.js API by checking match condition instead of looking up parent
    return leaf.containerEl.matches(".dn-editor.dn-leaf-view .workspace-leaf");
}

function nosuper<T>(base: new (...args: unknown[]) => T): new () => T {
    const derived = function () {
        return Object.setPrototypeOf(new Component, new.target.prototype);
    };
    derived.prototype = base.prototype;
    return Object.setPrototypeOf(derived, base);
}

export const spawnLeafView = (plugin: DailyNoteViewPlugin, initiatingEl?: HTMLElement, leaf?: WorkspaceLeaf, onShowCallback?: () => unknown): [WorkspaceLeaf, DailyNoteEditor] => {
    // When Obsidian doesn't set any leaf active, use leaf instead.
    let parent = plugin.app.workspace.activeLeaf as unknown as DailyNoteEditorParent;
    if (!parent) parent = leaf as unknown as DailyNoteEditorParent;

    if (!initiatingEl) initiatingEl = parent?.containerEl;

    const hoverPopover = new DailyNoteEditor(parent, initiatingEl!, plugin, undefined, onShowCallback);
    return [hoverPopover.attachLeaf(), hoverPopover];

};

export class DailyNoteEditor extends nosuper(HoverPopover) {
    onTarget: boolean;
    setActive: (event: MouseEvent) => void;

    abortController? = this.addChild(new Component());
    detaching = false;

    rootSplit: WorkspaceSplit;

    titleEl: HTMLElement;
    containerEl: HTMLElement;

    oldPopover = this.parent?.DailyNoteEditor;
    document: Document;

    id = crypto.randomUUID().slice(0, 8);

    static activeWindows(app: App) {
        const windows: Window[] = [window];
        const {floatingSplit} = app.workspace;
        if (floatingSplit) {
            for (const split of floatingSplit.children) {
                if (split.win) windows.push(split.win);
            }
        }
        return windows;
    }

    static containerForDocument(plugin: DailyNoteViewPlugin, doc: Document) {
        const rootDoc = plugin.app.workspace.rootSplit.containerEl.ownerDocument;
        if (doc !== rootDoc && plugin.app.workspace.floatingSplit)
            for (const container of plugin.app.workspace.floatingSplit.children) {
                if (container.doc === doc) return container;
            }
        return plugin.app.workspace.rootSplit;
    }

    static activePopovers(app: App) {
        return this.activeWindows(app).flatMap((win) =>
            DailyNoteEditor.popoversForWindow(win)
        );
    }

    static popoversForWindow(win?: Window) {
        return (Array.prototype.slice.call(win?.document?.body.querySelectorAll(".dn-leaf-view") ?? []) as HTMLElement[])
            .map(el => popovers.get(el)!)
            .filter(he => he);
    }

    hoverEl: HTMLElement;

    constructor(
        parent: DailyNoteEditorParent,
        public targetEl: HTMLElement,
        public plugin: DailyNoteViewPlugin,
        waitTime?: number,
        public onShowCallback?: () => unknown,
    ) {
        //
        super();

        if (waitTime === undefined) {
            waitTime = 300;
        }
        this.onTarget = true;

        this.parent = parent;
        this.waitTime = waitTime;
        this.state = PopoverState.Showing;

        this.rootSplit = new (
            WorkspaceSplit as unknown as ConstructableWorkspaceSplit
        )(plugin.app.workspace, "vertical");

        this.document = this.targetEl?.ownerDocument ?? activeDocument;
        this.hoverEl = this.document.defaultView!.createDiv({
            cls: "dn-editor dn-leaf-view",
            attr: {id: "dn-" + this.id},
        });
        const {hoverEl} = this;

        this.abortController!.load();
        this.timer = window.setTimeout(() => this.show(), waitTime);
        this.setActive = this._setActive.bind(this);
        if (hoverEl) {
            hoverEl.addEventListener("mousedown", this.setActive);
        }
        // custom logic begin
        popovers.set(this.hoverEl, this);
        this.hoverEl.addClass("dn-editor");
        this.containerEl = this.hoverEl.createDiv("dn-content");
        this.buildWindowControls();

    }

    _setActive(evt: MouseEvent) {
        evt.preventDefault();
        evt.stopPropagation();
        const targetLeaf = this.leaves()[0];

        // Force CodeMirror to recalculate its coordinate system
        // This fixes pointer offset issues when the popup window is dragged
        this.leaves().forEach(leaf => {
            const cm = leaf?.view?.editMode?.editor?.cm;
            if (cm?.requestMeasure) {
                cm.requestMeasure();
            }
        });
        this.plugin.app.workspace.setActiveLeaf(targetLeaf, {focus: true});
    }

    updateLeaves() {
        if (this.onTarget && this.targetEl && !this.document.contains(this.targetEl)) {
            this.onTarget = false;
            this.transition();
        }
        let leafCount = 0;
        this.plugin.app.workspace.iterateLeaves(() => {
            leafCount++;
        }, this.rootSplit);

        if (leafCount === 0) {
            this.hide(); // close if we have no leaves
        }
        this.hoverEl.setAttribute("data-leaf-count", leafCount.toString());
    }

    leaves() {
        const leaves: WorkspaceLeaf[] = [];
        this.plugin.app.workspace.iterateLeaves(leaf => {
            leaves.push(leaf);
        }, this.rootSplit);
        return leaves;
    }

    transition() {
        if (this.shouldShow()) {
            if (this.state === PopoverState.Hiding) {
                this.state = PopoverState.Shown;
                window.clearTimeout(this.timer);
            }
        } else {
            if (this.state === PopoverState.Showing) {
                this.hide();
            } else {
                if (this.state === PopoverState.Shown) {
                    this.state = PopoverState.Hiding;
                    this.timer = window.setTimeout(() => {
                        if (this.shouldShow()) {
                            this.transition();
                        } else {
                            this.hide();
                        }
                    }, this.waitTime);
                }
            }
        }
    }


    buildWindowControls() {
        this.titleEl = this.document.defaultView!.createDiv("popover-titlebar");
        this.titleEl.createDiv("popover-title");

        this.containerEl.prepend(this.titleEl);

    }

    attachLeaf(): WorkspaceLeaf {
        const rootDoc = this.plugin.app.workspace.rootSplit.containerEl.ownerDocument;
        this.rootSplit.getRoot = () => this.plugin.app.workspace[this.document === rootDoc ? "rootSplit" : "floatingSplit"]!;
        this.rootSplit.getContainer = () => DailyNoteEditor.containerForDocument(this.plugin, this.document);

        this.titleEl.insertAdjacentElement("afterend", this.rootSplit.containerEl);
        const leaf = this.plugin.app.workspace.createLeafInParent(this.rootSplit, 0);

        this.updateLeaves();
        return leaf;
    }

    onload(): void {
        super.onload();
        this.registerEvent(this.plugin.app.workspace.on("layout-change", () => this.updateLeaves()));
        this.registerEvent(this.plugin.app.workspace.on("layout-change", () => {
            // Ensure that top-level items in a popover are not tabbed
            this.rootSplit.children.forEach((item, index) => {
                if (item instanceof WorkspaceTabs && item.children[0]) {
                    this.rootSplit.replaceChild(index, item.children[0]);
                }
            });
        }));
    }

    onShow() {
        // Once we've been open for closeDelay, use the closeDelay as a hiding timeout
        const closeDelay = 600;
        window.setTimeout(() => (this.waitTime = closeDelay), closeDelay);

        this.oldPopover?.hide();
        this.oldPopover = null;

        this.hoverEl.toggleClass("is-new", true);

        this.document.body.addEventListener(
            "click",
            () => {
                this.hoverEl.toggleClass("is-new", false);
            },
            {once: true, capture: true},
        );

        if (this.parent) {
            this.parent.DailyNoteEditor = this;
        }

        // Remove original view header;
        const viewHeaderEl = this.hoverEl.querySelector(".view-header");
        viewHeaderEl?.remove();

        const sizer = this.hoverEl.querySelector(".workspace-leaf");
        if (sizer) this.hoverEl.appendChild(sizer);

        // Remove original inline tilte;
        const inlineTitle = this.hoverEl.querySelector(".inline-title");
        if (inlineTitle) inlineTitle.remove();

        this.onShowCallback?.();
        this.onShowCallback = undefined; // only call it once
    }

    shouldShow() {
        return this.shouldShowSelf() || this.shouldShowChild();
    }

    shouldShowChild(): boolean {
        return DailyNoteEditor.activePopovers(this.plugin.app).some(popover => {
            if (popover !== this && popover.targetEl && this.hoverEl.contains(popover.targetEl)) {
                return popover.shouldShow();
            }
            return false;
        });
    }

    shouldShowSelf() {
        // Don't let obsidian show() us if we've already started closing
        // return !this.detaching && (this.onTarget || this.onHover);
        return (
            !this.detaching &&
            !!(
                this.onTarget ||
                (this.state == PopoverState.Shown) ||
                this.document.querySelector("body>.modal-container")
            )
        );
    }

    show() {
        // native obsidian logic start
        if (!this.targetEl || this.document.body.contains(this.targetEl)) {
            this.state = PopoverState.Shown;
            this.timer = 0;
            this.targetEl.appendChild(this.hoverEl);
            this.onShow();
            this.plugin.app.workspace.onLayoutChange();
            // initializingHoverPopovers.remove(this);
            // activeHoverPopovers.push(this);
            // initializePopoverChecker();
            this.load();
        } else {
            this.hide();
        }
        // native obsidian logic end
    }

    onHide() {
        this.oldPopover = null;
        if (this.parent?.DailyNoteEditor === this) {
            this.parent.DailyNoteEditor = null;
        }
    }

    hide() {
        this.onTarget = false;
        this.detaching = true;
        // Once we reach this point, we're committed to closing

        // in case we didn't ever call show()


        // A timer might be pending to call show() for the first time, make sure
        // it doesn't bring us back up after we close
        if (this.timer) {
            window.clearTimeout(this.timer);
            this.timer = 0;
        }

        // Hide our HTML element immediately, even if our leaves might not be
        // detachable yet.  This makes things more responsive and improves the
        // odds of not showing an empty popup that's just going to disappear
        // momentarily.
        this.hoverEl.hide();

        // Leave this code here to observe the state of the leaves
        const leaves = this.leaves();
        if (leaves.length) {
            // Detach all leaves before we unload the popover and remove it from the DOM.
            // Each leaf.detach() will trigger layout-changed and the updateLeaves()
            // method will then call hide() again when the last one is gone.
            // leaves[0].detach();
            leaves[0].detach();
            // this.targetEl.empty();
        } else {
            this.parent = null;
            this.abortController?.unload();
            this.abortController = undefined;
            return this.nativeHide();
        }
    }

    nativeHide() {
        const {hoverEl, targetEl} = this;
        this.state = PopoverState.Hidden;
        hoverEl.detach();

        if (targetEl) {
            const parent = targetEl.matchParent(".dn-leaf-view");
            if (parent) popovers.get(parent)?.transition();
        }

        this.onHide();
        this.unload();
    }
}

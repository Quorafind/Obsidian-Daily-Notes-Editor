<script lang="ts">
    import type DailyNoteViewPlugin from "../dailyNoteViewIndex";
    import {
        MarkdownView,
        TAbstractFile,
        TFile,
        WorkspaceLeaf,
    } from "obsidian";
    import { spawnLeafView } from "../leafView";
    import { HOVER_LINK_SOURCE } from "../dailyNoteView";
    import { onDestroy, onMount } from "svelte";

    export let file: TAbstractFile;
    export let plugin: DailyNoteViewPlugin;
    export let leaf: WorkspaceLeaf;
    export let shouldRender: boolean = true;

    let editorEl: HTMLElement;
    let containerEl: HTMLElement;
    let title: string;

    let rendered: boolean = false;

    let createdLeaf: WorkspaceLeaf;
    let unloadTimeout: number | null = null;
    let measureTimeout: number | null = null;
    let editorHeight: number = 100; // Default minimum height

    // Track if this component is being destroyed
    let isDestroying = false;

    // Track if the note is collapsed
    let isCollapsed: boolean = false;

    onMount(() => {
        if (file instanceof TFile) {
            title = file.basename;
        }
    });

    $: if (editorEl && shouldRender && !rendered) {
        showEditor();
    } else if (editorEl && !shouldRender && rendered) {
        scheduleUnload();
    }

    onDestroy(() => {
        isDestroying = true;
        if (unloadTimeout) {
            window.clearTimeout(unloadTimeout);
            unloadTimeout = null;
        }
        if (measureTimeout) {
            window.clearTimeout(measureTimeout);
            measureTimeout = null;
        }
        if (rendered && createdLeaf) {
            unloadEditor();
        }
    });

    function showEditor() {
        if (!(file instanceof TFile)) return;
        if (rendered) return;
        if (isDestroying) return;

        // Clear any pending unload
        if (unloadTimeout) {
            window.clearTimeout(unloadTimeout);
            unloadTimeout = null;
        }

        try {
            [createdLeaf] = spawnLeafView(plugin, editorEl, leaf);
            createdLeaf.setPinned(true);

            void createdLeaf.setViewState({
                type: "markdown",
                state: {
                    file: file.path,
                    mode: "source",
                    source: false,
                    backlinks: !plugin.settings.hideBacklinks,
                    backlinkOpts: {
                        collapseAll: false,
                        extraContext: false,
                        sortOrder: "alphabetical",
                        showSearch: false,
                        searchQuery: "",
                        backlinkCollapsed: false,
                        unlinkedCollapsed: true,
                    },
                },
            });
            createdLeaf.parentLeaf = leaf;

            rendered = true;

            // Set a small timeout to allow the editor to render completely
            measureTimeout = window.setTimeout(() => {
                measureTimeout = null;
                if (createdLeaf && containerEl) {
                    // Get the actual height of the editor content
                    if (!(createdLeaf.view instanceof MarkdownView)) return;
                    const actualHeight =
                        createdLeaf.view.editMode?.editor?.cm?.dom?.innerHeight;
                    if (actualHeight && actualHeight > 0) {
                        editorHeight = actualHeight;
                    }
                }
            }, 400);
        } catch (error) {
            console.error("Error creating leaf view:", error);
        }
    }

    // Schedule unloading the editor with a delay to prevent flickering
    function scheduleUnload() {
        if (unloadTimeout) {
            window.clearTimeout(unloadTimeout);
        }

        // Use a longer timeout to prevent frequent load/unload cycles
        // and ignore spurious inview:false from container resizes
        unloadTimeout = window.setTimeout(() => {
            // Double-check shouldRender before unloading
            if (!shouldRender && rendered) {
                unloadEditor();
            }
        }, 2000);
    }

    // Unload the editor to free up resources
    function unloadEditor() {
        if (!rendered || !createdLeaf) return;

        try {
            // CRITICAL FIX: Before detaching, if this leaf is active,
            // switch to parent leaf to prevent Obsidian from jumping to a random leaf
            const workspace = plugin.app.workspace;
            const activeLeaf = workspace.activeLeaf;

            // Check if the leaf being unloaded is currently active or if activeLeaf is inside our view
            const isThisLeafActive = activeLeaf === createdLeaf;
            const isActiveLeafInOurView =
                activeLeaf && activeLeaf.parentLeaf === leaf;

            if (isThisLeafActive || isActiveLeafInOurView) {
                // Set the parent Daily Notes View leaf as active
                workspace.setActiveLeaf(leaf, { focus: false });
            }

            // Detach the leaf
            if (createdLeaf.detach) {
                createdLeaf.detach();
            }

            // Clear the editor element
            if (editorEl) {
                editorEl.empty();
            }

            rendered = false;

            // Keep the container height to prevent scroll jumps
            // The height will be maintained by the min-height we set earlier
        } catch (error) {
            console.error("Error unloading editor:", error);
        }
    }

    function handleFileIconClick() {
        if (!(file instanceof TFile)) return;
        if (leaf && !leaf.pinned) {
            void leaf.openFile(file);
        } else {
            void plugin.app.workspace.getLeaf(false).openFile(file);
        }
    }

    function handleTitleHover(event: MouseEvent) {
        if (!(file instanceof TFile)) return;
        plugin.app.workspace.trigger("hover-link", {
            event,
            source: HOVER_LINK_SOURCE,
            hoverParent: leaf.view,
            targetEl: event.currentTarget as HTMLElement,
            linktext: file.path,
            sourcePath: file.path,
        });
    }

    function handleEditorClick() {
        const editor = createdLeaf?.view?.editMode?.editor;
        if (editor && !editor.hasFocus()) {
            editor.focus();
        }
    }

    // Toggle collapse/expand state
    function toggleCollapse() {
        isCollapsed = !isCollapsed;
    }
</script>

<div
    class="daily-note-container"
    data-id="dn-editor-{file.path}"
    bind:this={containerEl}
    style="min-height: {isCollapsed ? 'auto' : editorHeight + 'px'};"
>
    <div
        class="daily-note"
        data-collapsed={isCollapsed}
    >
        {#if title}
            <div class="daily-note-title inline-title">
                <!-- Collapse/Expand button -->
                <!-- svelte-ignore a11y-interactive-supports-focus -->
                <!-- svelte-ignore a11y-click-events-have-key-events -->
                <span
                    role="button"
                    data-collapsed={isCollapsed}
                    class="collapse-button"
                    on:click={toggleCollapse}
                    title={isCollapsed ? "Expand" : "Collapse"}
                >
                    <svg
                        xmlns="http://www.w3.org/2000/svg"
                        width="24"
                        height="24"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        class="lucide lucide-chevron-down"
                        ><path d="m6 9 6 6 6-6" /></svg
                    >
                </span>
                <!-- svelte-ignore a11y-interactive-supports-focus -->
                <!-- svelte-ignore a11y-click-events-have-key-events -->
                <span
                    role="link"
                    class="clickable-link"
                    on:click={handleFileIconClick}
                    on:mouseover={handleTitleHover}
                    on:focus={() => {}}
                    data-title={title}>{title}</span
                >
            </div>
        {/if}
        <div
            class="daily-note-editor"
            data-collapsed={isCollapsed}
            aria-hidden="true"
            bind:this={editorEl}
            data-title={title}
            on:click={handleEditorClick}
        >
            {#if !rendered && shouldRender}
                <div class="editor-placeholder">Loading...</div>
            {/if}
            {#if !shouldRender && !rendered}
                <div class="editor-placeholder">Scroll to view content</div>
            {/if}
        </div>
    </div>
</div>

<style>
    .daily-note {
        margin-bottom: var(--size-4-5);
        padding-bottom: var(--size-4-8);
    }

    .daily-note[data-collapsed="true"] {
        margin-bottom: 0;
        padding-bottom: 0;
    }

    .daily-note-editor {
        min-height: 100px;
    }

    .daily-note-editor[data-collapsed="true"] {
        display: none;
    }

    .collapse-button {
        margin-left: calc(var(--size-4-8) * -1);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        border-radius: 4px;
        color: var(--text-muted);
        transition: background-color 0.2s ease;
    }

    .collapse-button:hover {
        /* background-color: var(--background-modifier-hover); */
        color: var(--text-normal);
    }

    .collapse-button[data-collapsed="true"] {
        transform: rotate(-90deg);

        transition: transform 0.2s ease;
    }

    .daily-note .collapse-button {
        display: none;
        color: var(--text-muted);
    }

    .daily-note:hover .collapse-button {
        display: block;
    }

    .daily-note .collapse-button:hover {
        color: var(--text-normal);
    }

    .daily-note:has(.is-readable-line-width) .daily-note-title {
        max-width: calc(var(--file-line-width) + var(--size-4-4));
        width: calc(var(--file-line-width) + var(--size-4-4));
        margin-left: auto;
        margin-right: auto;
        margin-bottom: var(--size-4-8);
        display: flex;
        align-items: center;
        justify-content: start;

        gap: var(--size-4-2);
    }

    .daily-note:not(:has(.is-readable-line-width)) .daily-note-title {
        display: flex;
        justify-content: start;
        align-items: center;
        width: 100%;
        padding-left: calc(
            calc(100% - var(--file-line-width)) / 2 - var(--size-4-2)
        );
        padding-right: calc(
            calc(100% - var(--file-line-width)) / 2 - var(--size-4-2)
        );
        margin-top: var(--size-4-8);

        gap: var(--size-4-2);
    }

    .clickable-link {
        cursor: pointer;
        text-decoration: none;
    }

    .clickable-link:hover {
        color: var(--color-accent);
        text-decoration: underline;
    }

    .editor-placeholder {
        display: flex;
        justify-content: center;
        align-items: center;
        height: 100px;
        color: var(--text-muted);
        font-style: italic;
    }
</style>

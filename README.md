# ChatGPT Workflow 0.4.15

An unsigned, source-available WebExtension for desktop Firefox 115+ and compatible Zen builds. No build step, package installation, account API token, or server is needed.

## Features

- Cmd/Ctrl-click and middle-click navigation, including recognized sidebar destinations and conversation branching.
- Resolve prompt–response pairs or ranges, complete Markdown sections, and automatically collapse recognized pre-response disclosures.
- Message bookmarks, heading/message resume points, and private per-conversation next-action notes.
- Model, reasoning effort and timestamp pills; exchange count and conversation navigator where complete history is available. Inline workflow labels are excluded from copied response text.
- Bulk cleanup by date with mandatory project protection and a separate saved-file review. Chat deletion is irreversible; review candidates before confirming. See [cleanup details and limitations](CHANGELOG.md#changes-in-030--bulk-cleanup-by-date).

For version-specific changes, compatibility limitations and historical test results, see [CHANGELOG.md](CHANGELOG.md).

## Build / package the Firefox or Zen extension

There is no compilation, bundler, Node.js or npm dependency to install. An XPI is a standard ZIP archive containing the extension files, with `manifest.json` at the archive root (not inside an enclosing project folder).

### From Git (recommended)

Install Git if needed, then run in Terminal (macOS/Linux, or Git Bash on Windows):

```sh
git clone https://github.com/sigbrk/ChatGPT-Workflow.git
cd ChatGPT-Workflow
git archive --format=zip --output=../chatgpt-workflow.xpi HEAD manifest.json icon.svg src
```

The output is `chatgpt-workflow.xpi` in the parent directory of the cloned repository. The archive contains the committed files at `HEAD` only. To package a newer committed version from an existing clone, run `git pull --ff-only` first and repeat the archive command. To package a specific tag or commit, replace `HEAD` with that ref.

### From a downloaded source ZIP or uncommitted local edits

Alternatively, use GitHub's **Code → Download ZIP**, extract it, and open Terminal in the extracted directory containing `manifest.json`. On macOS/Linux (with the standard `zip` utility), run:

```sh
# Replace the previous local build, if one exists.
rm -f ../chatgpt-workflow-local.xpi
zip -r ../chatgpt-workflow-local.xpi manifest.json icon.svg src -x '*/.DS_Store' '*/._*'
```

This includes current working-tree files, even uncommitted edits. Do not compress the enclosing project folder in Finder or use GitHub's unmodified source ZIP as the XPI: the manifest must be at the archive root. The packaging commands deliberately omit the README, changelog, Git metadata and tests. The resulting XPI can also be named with a `.zip` extension for temporary loading; changing the extension does not sign it.

### Verify the package

For the Git build (substitute the local build filename if applicable):

```sh
unzip -t ../chatgpt-workflow.xpi
unzip -Z1 ../chatgpt-workflow.xpi
```

Check that the integrity test passes and the archive includes these root-level entries:

```text
manifest.json
icon.svg
src/
  background.js
  content.js
  ...
```

These commands create an **unsigned** extension. Packaging alone does not make it eligible for permanent installation in a browser that requires Mozilla signatures.

## Install for testing

1. Open `about:debugging#/runtime/this-firefox` in Firefox or Zen.
2. Click **Load Temporary Add-on** and select the newly built `chatgpt-workflow.xpi` (or `chatgpt-workflow-local.xpi`). Alternatively select `manifest.json` directly in the cloned/extracted source directory; no archive is needed for temporary installation.
3. Reload any already-open `https://chatgpt.com` tabs.
4. Verify that **ChatGPT Workflow** appears under Temporary Extensions. The extension attempts to open an installation confirmation tab and adds an ON badge to its toolbar icon.
5. On ChatGPT, open a conversation and look for Workflow in the upper-right corner, just below the native chat header, or click the extension icon and check the diagnostics. The popup distinguishes the background process, the page script, and the count of recognized messages.

## Updating an existing installation

Build the updated XPI using the commands above. For a permanent installation on a browser that accepts the package's signature status, open `about:addons` → gear menu → **Install Add-on From File**, select the XPI, and install over the existing extension (do not uninstall it first). For a temporary installation, load the updated XPI again from `about:debugging`. Then refresh ChatGPT. The add-on ID `chatgpt-workflow@local.tools`, permissions and existing storage keys are unchanged. If you previously had to restart Zen after installation, the same may be necessary for the update. This package remains unsigned.

## Installation troubleshooting

- If it is absent from Temporary Extensions, the browser has not installed it. Extract the source ZIP and select `manifest.json` directly. If that still fails, open the Browser Console (Cmd+Shift+J on macOS, Ctrl+Shift+J on other platforms), clear it, retry, and look for `addons.xpi`, `WebExtensions`, `manifest` or `[CGW]` errors. Share the error and the version from `about:support`.
- If it appears but the page script is not responding, reload a normal (not private) ChatGPT tab and check site permissions.
- If the page script is active but recognizes zero messages in a populated chat, the DOM adapter may need updating.
- This version uses Manifest V2 to simplify host permission behavior, retains the same add-on ID and requires Firefox 115 or newer (the introduction of `storage.session`). It remains unsigned. It has not been loaded in a real Firefox/Zen runtime here.

Temporary installation ends when the browser restarts. Firefox requires Mozilla signing for ordinary permanent installation; Zen's behavior depends on the build and signature enforcement configuration. This archive is not signed or published. A permanent private build can be submitted to Mozilla Add-ons as an unlisted/self-distributed extension; see https://extensionworkshop.com/documentation/publish/signing-and-distribution-overview/ . Do not disable browser security checks to install it.

## Use

### New tabs

- Cmd-click (macOS), Ctrl-click, or middle-click a conversation or recognized sidebar navigation link/control. It opens in a background tab; Shift plus the gesture opens it in the foreground.
- Normal clicks remain unchanged. External links and nested menu buttons are not intercepted.
- Project/GPT URLs are retained when the actual link exposes them. A URL-less generic New Chat button uses `https://chatgpt.com/`; project-specific behavior without a URL cannot safely be reconstructed.
- New tabs retain the originating Firefox container. Ordinary newly opened tabs use an opener relationship, but are not recorded as conversation branches.

### Resolve troubleshooting messages

- Each supported user/assistant turn has **Resolve** and **Start range** controls. By default, Resolve includes the adjacent user prompt and assistant answer when both are identifiable and loaded. Shift-click Resolve to resolve only the selected turn. Disable **Resolve prompt and response together** in the extension popup if you prefer individual resolution. Unloaded, unidentified, or visibly nonadjacent turns are not automatically paired.
- To collapse a sequence, click **Start range** on its first message and **Resolve to here** on its last (either order works). With pairing enabled, the selection expands to include associated prompts/responses at the range boundaries. Shift-click **Resolve to here** for the exact selected loaded range.
- Adjacent resolved, currently loaded turns collapse into one compact placeholder, “N resolved messages”. Recognized native message adornments and empty exchange wrappers are hidden too. **Restore** on the placeholder removes those resolved marks and restores the entire displayed group. Old saved marks continue to work as before; they are not retroactively paired.
- The **Workflow** panel (upper-right) displays a compact resolved count when relevant. **Show resolved** temporarily reveals all loaded resolved turns, while **More → Restore all** permanently clears the local marks for that conversation, including unloaded turns.
- Marks are stored by conversation ID and message identity; reloading or remounting messages reapplies them. Another tab viewing the same conversation receives storage updates.
- This only changes the UI. The actual messages, conversation context, generated outputs, and site data remain intact. It does not reduce model context or token usage. It does not copy resolved marks into a newly branched conversation.
- Ranges contain **currently mounted, identifiable turns only**. If an endpoint has unloaded, range selection is rejected. If a virtualized list has gaps, unloaded intermediate turns cannot be marked automatically; load and resolve them separately. Group restore also affects only the displayed group; use Restore all to clear unloaded marks. The extension does not derive message identity from a DOM ordinal or message text. Existing site-provided search-unit keys are retained for compatibility; some ChatGPT builds use position-derived search-unit keys that can change after history loads. That identity limitation is not changed by 0.2.3.

### Complete individual sections (introduced in 0.2.0)

- Click **Complete** next to a rendered heading in an assistant message. The heading remains visible with a Done badge/button and its body collapses up to the next heading of the same or higher level in that Markdown content block. This includes paragraphs, code blocks, lists, tables, and subordinate headings. Content above the heading and the next peer section stay visible.
- Click **Done · Expand** to review a completed section without removing its mark; click **Done · Collapse** to hide it again. Click **Reopen** to remove the completion mark and show the section again. Expanding a completed parent does not remove completion marks from its child sections.
- The Workflow panel includes **Show completed** / **Collapse completed**, a compact count of completed sections, and **More → Clear completion marks** (only for the current conversation, including unloaded sections). Completion and whole-message resolution are independent and can be enabled independently in the extension popup. A resolved message must be shown or restored before accessing the sections inside it.
- Completion marks persist across reloads and message remounts and synchronize with other open tabs of the same chat. Temporary expansion is per-tab and resets on navigation/reload. Storage uses a separate `cgw:completed:<conversation ID>` key containing deterministic hashes of message identity and heading outline (including duplicate occurrence); it does not store heading text or bodies. Hashes are identifiers, not encryption. Editing a heading or changing its message identity/outline may leave an unmatched stored mark; clear marks from the panel if necessary. Identically named duplicate headings are distinguished by occurrence, so inserting/reordering identical headings can shift their identities.
- Supported sections are semantic HTML `h1`–`h6` headings within recognized assistant Markdown/prose containers or identifiable assistant content units. Plain bold lines and headings inside quotes, code, tables or lists are not treated as section boundaries. The last heading in a content block includes trailing text in that block. Separate Markdown blocks are treated separately. Empty headings and sections containing unwrapped non-whitespace text that cannot safely be collapsed without altering React-owned DOM are skipped. Site layout changes may require adapter fixes.
- Completion is cosmetic and does not change ChatGPT's messages or model context.

### Conversation branches

- Use ChatGPT's native message menu **More actions → Branch in new chat**. The extension observes this action, remembers the parent conversation and optional message identity, and correlates the resulting conversation URL in the source tab or a recently opened related tab. It does not scrape the sidebar or use ChatGPT private APIs.
- A native branch opened in another tab is attached to its original chat when both tabs share a window and container. If ChatGPT replaces the source tab, **Keep original chat open** (on by default) reopens the parent in the background and requests attachment of the branch.
- Workflow → More shows a persistent indented tree for the current conversation family. Click an entry to focus an existing matching tab or open it. Cmd/Ctrl/middle-click opens a new background tab. Paste a parent chat URL to link an older or missed branch, or use **Unlink parent** to correct a relationship. Cycles are rejected.
- **Group open tabs** requests tab ancestry for known parent/child pairs currently open in the same window and Firefox container; it does not open every conversation. Pinned tabs are skipped.
- Browser `openerTabId` is used for tab ancestry. If Tree Style Tab is installed, the optional integration also requests its documented `attach`/`detach` operations. Whether those relationships are visually nested depends on the browser/tab manager and its configuration. Zen's native sidebar may not render tree ancestry. The in-page tree is independent of the sidebar and works without Tree Style Tab.
- Branch discovery is best-effort: English labels/known test IDs, and a 45-second correlation window. If the site delays creating a conversation URL, opens an uncorrelatable tab, changes its markup, or the user navigates concurrently, tracking can miss or misidentify a branch. There is no authoritative branch-history API in use. Existing branches aren't inferred from their titles or incomplete message lists; manually link them. No direct branch API requests are made. Modified clicks can replay the native action as described in 0.4.9.

## Local data and permissions

- `https://chatgpt.com/*` — access to ChatGPT's DOM and tab URLs. No access to other websites through content scripts.
- `storage` — local settings, conversation/message IDs, hashed section identities, conversation URLs/titles, branch edges; in-memory browser-session storage for recent branch/navigation correlation. Bookmarks and resume points additionally store short local text previews (up to 120 characters), stable IDs and approximate position hints; full message bodies are not saved. Next-action notes are explicitly saved plain text (up to 2,000 characters) in the per-chat workpoint record.
- `webNavigation` — correlate native branch creation with browser navigation events. Only relevant ChatGPT navigation targets are retained temporarily; Firefox can deliver creation events for other URLs before the code filters them.
- `cookies` — needed by Firefox's Tabs API to read and preserve the opaque `cookieStoreId` when opening tabs. The extension never invokes `browser.cookies` or reads cookie values.
- Optional local communication with the installed Tree Style Tab extension contains browser tab IDs and attachment commands only.
- No analytics, third-party servers, or cloud sync. The selected-text handoff and autosend feature has been removed; there is no composer insertion or submission path. Message resolution, bookmarks and branch tracking do not use private APIs. The opt-in bulk cleanup and optional model labels use same-origin internal web API requests only as described in the [changelog](CHANGELOG.md). Private browsing is disabled. Local data is shared across ChatGPT tabs in this browser profile by conversation ID, not synchronized across devices. Removing the extension normally removes its local storage; disabling features preserves existing marks and relationships. Restore all and Unlink parent can modify current-chat data.

## Compatibility and maintenance

This is a local development build, not a verified production release. The DOM adapter targets both the older `data-turn` / `data-message-id` layout and the newer `data-turn-key` / `data-content-search-unit-key` layout. Some account variants, translated labels, Work sessions, or future UI changes may not match. Messages without stable IDs are skipped. React may remount nodes; the MutationObserver reinstalls controls and reapplies marks. The envelope adapter uses explicit exchange and measured-turn ownership where available, and known marker structures and recognizable English message-control labels elsewhere. Unknown siblings outside identified exchanges and visible virtualization gaps remain boundaries to avoid hiding unrelated UI or pairing unrelated messages. If a new layout has unrecognized controls or externally reserved heights, some may remain visible. If virtualization provides no observable gap at all, DOM adjacency alone cannot guarantee conversational adjacency.

`src/dom.js` holds selectors and identity extraction. `src/content.js` controls clicks, message rendering and the tree panel. `src/background.js` serializes writes, tracks branches, and manages tabs. `src/handoff.js` implements native branch replay only. `src/core.js` implements pure URL, range, state and graph logic. No transpilation or bundler is required.

## Tests

The repository includes offline test fixtures. They are not required to build the XPI.

```sh
node --test tests/*.test.js
# Optional, with Python Playwright and Chromium installed:
python tests/dom_test.py
python tests/cleanup_ui_test.py
python tests/bookmark_test.py
python tests/model_labels_test.py
python tests/model_labels_compat_test.py
python tests/model_placement_test.py
python tests/analysis_collapse_test.py
python tests/message_times_test.py
python tests/workpoint_test.py
python tests/handoff_test.py
python tests/navigation_regression_test.py
python tests/sidebar_navigation_test.py
python tests/surfaces_test.py
python tests/message_count_test.py
python tests/inline_copy_test.py
```

The Node suite exercises URL safety, ranges, resolution persistence, section identity and completion storage, graph/cycle logic, concurrent writes, native branch correlation in new/same tabs, an event-order race, manual linking and same-container grouping using mocked browser APIs. The optional Chromium test uses an isolated about:blank HTML fixture, a test-only URL getter and mocked extension APIs. It checks both DOM layouts, Cmd/Ctrl/middle-click, native action preservation, range collapse, temporary reveal, remount, simulated SPA URL change, group restore, branch action, tree navigation and disabling controls. Section fixtures cover code, prose, tables, sibling and nested heading boundaries, independent nested completion, duplicate headings, both supported message layouts, temporary expansion, remounting, conversation changes, unrelated heading insertion, cross-tab storage updates, and independently disabling/clearing completion marks. Additional tests cover 14 existing resolved marks, nested shared exchange wrappers, selection chips, reasoning and action bars, empty vertical spacing, detached sibling controls, automatic pairing, modifier override, settings, and barriers from virtual spacers/unidentified turns. New measured-turn tests include unlabeled native controls, detached action strips inside height-measured containers, hidden duplicate timelines, partial resolution, unloaded measured rows and a privacy-filtered layout report. Cleanup tests cover date cutoffs, pagination, project/unknown exclusion, shared projects, changed membership, unavailable inventory, exact reviewed IDs, file project exclusion, account switching, cancellation, rate limits and explicit confirmation. The separate offline cleanup UI fixture checks the date-filtered scan, selection and typed confirmation, a newly moved project chat, and independent file soft-deletion. No real ChatGPT account or real Firefox/Zen extension runtime was tested. The bookmark fixtures exercise independent settings, local previews, per-chat storage, resolved-target reveal, virtual remounting, bounded failure, cancellation, and the compact panel. Before relying on it, smoke-test the features in your own browser.

## References

- Firefox tab creation and opener relationships: https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/tabs/create
- Firefox tab updates: https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/tabs/update
- Navigation target events: https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/webNavigation/onCreatedNavigationTarget
- Tree Style Tab API: https://github.com/piroor/treestyletab/wiki/API-for-other-addons
- ChatGPT native branching: https://help.openai.com/en/articles/6825453-chatgpt-release-notes
- New layout report (September 2026): https://github.com/steipete/oracle/issues/517
- Older DOM structure reference: https://github.com/sevenevesai/capsula/blob/main/docs/chatgpt-dom-structure.md
- Temporary add-on install: https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/

- Current measured-turn structure: https://github.com/JoonJ14/ai-conversation-navigator/blob/main/DOM-REFERENCE.md
- Signed-in DOM reference fixture: https://github.com/rashidazarang/chatgpt-chat-exporter/blob/master/test/fixtures/chatgpt-signed-in-2026.html

- Project listing and per-project pagination (third-party reverse-engineering reference): https://github.com/brianjlacy/export-chatgpt/blob/main/_docs/PROJECTS_FILES_RESEARCH.md
- Project membership metadata: https://github.com/ericblue/memspan/tree/main/export-chatgpt-conversations
- Conversation deletion request reference: https://github.com/arush-sal/bulk-delete-chatgpt-conversations
- File deletion request reference: https://community.openai.com/t/unable-to-delete-a-specific-file-from-space-delete-batch-returns-409/1411257

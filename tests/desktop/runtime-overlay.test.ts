import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("Desktop Web runtime overlay", () => {
  it("预取和翻章都请求相邻章节，打开阅读预览时不等待全书目录", () => {
    const asset = (name: string) => readFileSync(join(process.cwd(), "dist/public", name), "utf8");
    const code = asset("app.js");
    const opening = code.slice(code.indexOf("async function openReadingPreview("), code.indexOf("function closeReadingPreview("));
    expect(opening).toContain("await loadReadingChapter(target.id");
    expect(opening).not.toContain("ensureCompleteDirectory");
    expect(asset("theme-init.js")).toContain("encodeURIComponent(routeChapterId)}?view=reader");
    expect(code).toContain("encodeURIComponent(target.id)}?view=reader");
    expect(code).toContain("chapter.navigation.map");
    expect(asset("index.html")).toContain("desktop-reader-navigation-v1");
    expect(asset("index.html")).toContain("20261220-desktop-reader-v2");
  });

  it("仅在分卷展开或用户请求下一页时加载目录", () => {
    const code = readFileSync(join(process.cwd(), "dist/public/app.js"), "utf8");
    const selectWork = code.slice(code.indexOf("async function selectWork("), code.indexOf("async function loadVolumeChapters("));
    const loadVolume = code.slice(code.indexOf("async function loadVolumeChapters("), code.indexOf("function hasCompleteDirectory("));
    expect(selectWork).toContain("?directory=volumes");
    expect(selectWork).not.toContain("loadAllVolumeChapters");
    expect(loadVolume).not.toContain("apiAllPages");
    expect(loadVolume).toContain("apiPage(path, volume.nextChapterPage ?? 1, volumeChapterPageSize)");
    expect(code).toContain("data-volume-more");
    expect(readFileSync(join(process.cwd(), "dist/public/index.html"), "utf8")).toContain("desktop-directory-pages-v1");
  });

  it("keeps Desktop Web modules outside the Scriverse runtime source", () => {
    const prepareSource = readFileSync(join(process.cwd(), "scripts/prepare-runtime.mjs"), "utf8");
    const overlayPatch = readFileSync(join(process.cwd(), "runtime-overlay/web.patch"), "utf8");
    const addedLines = overlayPatch
      .split("\n")
      .filter((line) => line.startsWith("+") && !line.startsWith("+++"))
      .join("\n");
    const gitAttributes = readFileSync(join(process.cwd(), ".gitattributes"), "utf8");

    expect(prepareSource).not.toContain('"public/desktop-workspace.js",\n  "public/vendor');
    expect(prepareSource).toContain('gitApply("--check")');
    expect(prepareSource).toContain('"apply", "--recount"');
    expect(prepareSource).toContain("cpSync(overlayPublic");
    expect(prepareSource).toContain("standalone patch operator");
    expect(prepareSource).toContain('["--check", stagedApplicationPath]');
    expect(overlayPatch).toContain("diff --git a/public/app.js b/public/app.js");
    expect(overlayPatch).not.toMatch(/^\+\+$/mu);
    expect(overlayPatch).toContain("createDesktopWorkspaceController");
    expect(overlayPatch).toContain('createLatestAsyncQueue((options) => persistChapterOnce(options), mergeLatestChapterSaveRequest)');
    expect(overlayPatch).toContain("return chapterSaveQueue.request({ automatic: options.automatic === true });");
    expect(addedLines).not.toContain("return persistChapter({ automatic });");
    for (const id of [
      "desktop-sync-dialog",
      "desktop-sync-dialog-close",
      "desktop-sync-list",
      "desktop-sync-summary",
      "desktop-sync-refresh",
      "desktop-sync-switch",
      "desktop-conflict-dialog",
      "desktop-conflict-close",
      "desktop-conflict-base",
      "desktop-conflict-local",
      "desktop-conflict-server",
      "desktop-conflict-final",
      "desktop-conflict-use-local",
      "desktop-conflict-use-server",
      "desktop-conflict-use-merged",
      "desktop-conflict-cancel",
      "desktop-conflict-resolve"
    ]) {
      expect(overlayPatch).toContain(`id="${id}"`);
    }
    expect(gitAttributes).toContain("runtime-overlay/*.patch text eol=lf");
    expect(existsSync(join(process.cwd(), "runtime-overlay/public/desktop-workspace.js"))).toBe(true);
    expect(existsSync(join(process.cwd(), "runtime-overlay/public/desktop-local-ai-offline.js"))).toBe(true);
    expect(existsSync(join(process.cwd(), "runtime-overlay/public/desktop-local-ai-catalog.js"))).toBe(true);
    expect(existsSync(join(process.cwd(), "runtime-overlay/public/desktop-local-ai-stream.js"))).toBe(true);
    expect(existsSync(join(process.cwd(), "runtime-overlay/public/desktop-ai-feed-scroll.js"))).toBe(true);
    expect(prepareSource).toContain("desktop-ai-feed-scroll.js");
    expect(existsSync(join(process.cwd(), "runtime-overlay/public/latest-async-queue.js"))).toBe(true);
  });

  it("在网页剪贴板不可用时通过受限 Desktop bridge 复制文本", () => {
    const overlayPatch = readFileSync(join(process.cwd(), "runtime-overlay/web.patch"), "utf8");

    expect(overlayPatch).toContain("diff --git a/public/ai-message-actions.js b/public/ai-message-actions.js");
    expect(overlayPatch).toContain("copyWithDesktopClipboard");
    expect(overlayPatch).toContain("globalThis.scriverseDesktopClipboard");
    expect(overlayPatch).toContain('"/ai-message-actions.js?v=20260906-desktop-clipboard-v1"');
  });

  it("基于 Server 1.1.8 保留双方静态资源缓存标记", () => {
    const overlayPatch = readFileSync(join(process.cwd(), "runtime-overlay/web.patch"), "utf8");

    expect(overlayPatch).toContain("feature=ai-context-meter-ring-only-v2");
    const stylesheet = overlayPatch.split("\n").find((line) => line.includes('href="/styles.css?'));
    expect(stylesheet).toContain("feature=galaxy-detail-wheel-scroll-v1");
    const applicationEntry = overlayPatch.split("\n").find((line) => line.startsWith('+    <script type="module" src="/app.js'));
    expect(applicationEntry).toContain("feature=ai-write-plan-status-sync-v1");
    expect(applicationEntry).toContain("feature=writing-goal-module-navigation-v2");
    expect(applicationEntry).toContain("feature=chapter-line-scroll-bind-v1");
    expect(applicationEntry).toContain("feature=invite-registration-v1");
    expect(applicationEntry).toContain("feature=character-attributes-prune-v1");
    expect(applicationEntry).toContain("feature=chapter-directory-performance-v2");
    expect(applicationEntry).toContain("feature=chapter-directory-click-priority-v1");
    expect(applicationEntry).toContain("feature=mobile-offline-runtime-v6");
    expect(applicationEntry).toContain("feature=ai-title-first-turn-v1");
    expect(applicationEntry).toContain("feature=ai-title-xml-v1");
    expect(applicationEntry).toContain("feature=draft-editor-transition-v2");
    expect(applicationEntry).toContain("feature=vditor-submit-sync-v1");
    expect(applicationEntry).toContain("feature=ai-optimistic-send-v1");
    expect(applicationEntry).toContain("feature=chapter-auto-title-menu-v1");
    expect(applicationEntry).toContain("feature=chapter-insert-menu-v1");
    expect(applicationEntry).toContain("feature=chapter-switch-skeleton-v1");
    expect(applicationEntry).toContain("feature=captcha-retry-same-image-v1");
    expect(applicationEntry).toContain("feature=relationship-index-dialog-poll-v1");
    expect(applicationEntry).toContain("feature=desktop-quit-confirmation-v1");
    expect(overlayPatch).toContain("feature=annotation-bubble-visibility-v1");
  });

  it("merges local models into every workspace picker and marks them with a local badge", () => {
    const overlayPatch = readFileSync(join(process.cwd(), "runtime-overlay/web.patch"), "utf8");

    expect(overlayPatch).toContain("loadDesktopLocalAiCatalog()");
    expect(overlayPatch).toContain('import { isDesktopWorkspaceSelectableModel, mergeDesktopLocalAiModels } from "/desktop-local-ai-catalog.js');
    expect(overlayPatch).toContain("applyAiModels(mergeDesktopLocalAiModels(models, localCatalog.models))");
    expect(overlayPatch).toContain("isDesktopWorkspaceSelectableModel(model, isSelectableModel)");
    expect(overlayPatch).toContain("mergeDesktopLocalAiModels(taskModels, localCatalog.models).filter((model) => isDesktopWorkspaceSelectableModel(model, isSelectableModel))");
    expect(overlayPatch).toContain("[relationshipCharacters, taskModels, taskDefaults, localCatalog] = await Promise.all");
    expect(overlayPatch).toContain("mergeDesktopLocalAiModels(taskModels, localCatalog.models)");
    expect(overlayPatch).toContain("desktopAiModelOptionLabel(model)");
    expect(overlayPatch).toContain('return model?.scope === "local" ? `本地 · ${label}` : label;');
    expect(overlayPatch).toContain("bridge.completeAgentRound({");
    expect(overlayPatch).toContain("runtimeModel: desktopProviderRuntimeModel(model)");
    expect(overlayPatch).toContain("/desktop-local-ai/runs/");
    expect(overlayPatch).not.toContain("/desktop-local-ai/prepare");
    expect(overlayPatch).toContain("desktopOfflineLocalAiSystemPrompt({ ...context, toolNames: tools.map((tool) => tool.function.name) })");
    expect(overlayPatch).toContain("...desktopOfflineLocalAiMessages(history, currentInstruction, Number.POSITIVE_INFINITY)");
    expect(overlayPatch).toContain("desktopOfflineWebChatResponse");
    expect(overlayPatch).not.toContain("if (desktopOfflineMode) return sendDesktopOfflineAi()");
    expect(overlayPatch).not.toContain('$("#ai-history-toggle").disabled = true');
    expect(overlayPatch).not.toContain('$("#ai-new-conversation").disabled = true');
    expect(overlayPatch).not.toContain("openDesktopOfflineLocalAi({ showWorkspace: false })");
    expect(overlayPatch).toContain("desktopOfflineUserTurn({");
    expect(overlayPatch).toContain("runDesktopOfflineAgentLoop({");
    expect(overlayPatch).toContain("processSteps: completed.processSteps");
    expect(overlayPatch).toContain('appendMessage("user", userTurn.content, userTurn.citations, null, userTurn.metadata, null, { tab })');
    expect(overlayPatch).toContain('scope.className = "ai-model-option-scope is-local"');
    expect(overlayPatch).toContain('scope.textContent = "本地"');
    expect(overlayPatch).not.toContain("function aiModelLocalIconMarkup()");
    expect(overlayPatch).not.toContain('icon.setAttribute("aria-label", "Desktop 本地模型")');
    expect(overlayPatch).not.toContain("ai-model-option-image.is-local");
    expect(overlayPatch.match(/feature=desktop-local-model-badge-only-v1/g)).toHaveLength(1);
  });

  it("uses the normal assistant stream UI and keeps local scope only in the model-list badge", () => {
    const overlayPatch = readFileSync(join(process.cwd(), "runtime-overlay/web.patch"), "utf8");
    const addedLines = overlayPatch
      .split("\n")
      .filter((line) => line.startsWith("+") && !line.startsWith("+++"))
      .join("\n");

    expect(overlayPatch).toContain("desktopProviderChatResponse");
    expect(overlayPatch).toContain("completeWithDesktopProvider");
    expect(overlayPatch).toContain("bridge.completeAgentRound({");
    expect(overlayPatch).toContain("if (forwardEvents) onProviderEvent(event, generationRound)");
    expect(overlayPatch).toContain("desktopProviderCompletedToolCalls(completion?.body, emittedToolCallIds)");
    expect(overlayPatch).toContain('onProviderEvent({ type: "tool-call", toolCall }, Math.max(1, generationRound))');
    expect(overlayPatch).toContain('emit("tool_call", { ...event.toolCall, round })');
    expect(overlayPatch).toContain('taskType: "chat"');
    expect(overlayPatch).toContain("messageId: completed.conversationMessage?.id");
    expect(overlayPatch).toContain('writingSuggestion: ["continue", "polish"].includes(completed.taskType) ? completed : null');
    expect(overlayPatch).not.toContain('if (taskType !== "chat" || desktopProviderModel)');
    expect(overlayPatch).toContain("async function streamChat(requestHolder, body, idempotencyKey, { endpoint = null, responseFactory = null } = {})");
    expect(overlayPatch).toContain('new Set(["continuation", "delta", "replace", "process_step"');
    expect(overlayPatch).toContain('eventName === "replace"');
    expect(overlayPatch).toContain('emit("process_step", { id: "provider-thinking-1", type: "thinking", round: 1, content: "", append: false })');
    expect(overlayPatch).not.toContain("createDesktopProviderPendingMessage");
    expect(overlayPatch).not.toContain('appendMessage("user", instruction, citations, null, desktopProviderUserMetadata, null, { tab })');
    const persistenceIndex = overlayPatch.indexOf("const persistedUserMessage = await persistAiConversationMessage");
    const optimisticIdentityIndex = overlayPatch.indexOf("attachMessageIdentity(requestHolder.optimisticUserMessage", persistenceIndex);
    const pendingCleanupIndex = overlayPatch.indexOf("requestHolder.pendingAssistantMessage?.remove()", optimisticIdentityIndex);
    const responseFactoryIndex = overlayPatch.indexOf("responseFactory: desktopOfflineMode", pendingCleanupIndex);
    expect(overlayPatch.indexOf("desktopProviderChatResponse({", responseFactoryIndex)).toBeGreaterThan(responseFactoryIndex);
    expect(persistenceIndex).toBeGreaterThan(-1);
    expect(optimisticIdentityIndex).toBeGreaterThan(persistenceIndex);
    expect(pendingCleanupIndex).toBeGreaterThan(optimisticIdentityIndex);
    expect(responseFactoryIndex).toBeGreaterThan(pendingCleanupIndex);
    expect(overlayPatch).toContain("feature=desktop-provider-stream-v1");
    expect(overlayPatch).toContain("feature=desktop-offline-chat-stream-v1");
    expect(overlayPatch).toContain("pinScrollContainerAndFollow");
    expect(overlayPatch).toContain("isProgrammaticScroll(feed)");
    expect(overlayPatch).toContain("overflow-anchor: none");
    expect(overlayPatch).not.toContain("createDesktopLocalAiPendingMessage");
    expect(addedLines).not.toContain("本地模型");
    expect(addedLines).not.toContain("本地助手");
    expect(addedLines).not.toContain('formatAiMessageMeta(model.displayName, outputTokens, undefined, "本地"');
    expect(addedLines.match(/scope\.textContent = "本地"/gu)).toHaveLength(1);
  });

  it("shows the active workspace in the header and footer with a settings switch action", () => {
    const overlayPatch = readFileSync(join(process.cwd(), "runtime-overlay/web.patch"), "utf8");

    expect(overlayPatch).toContain('id="desktop-switch-button"');
    expect(overlayPatch).toContain('<div class="settings-detail-actions">');
    expect(overlayPatch).toContain('id="desktop-switch-button" class="ghost-button settings-parent-button hidden"');
    expect(overlayPatch).not.toContain('id="desktop-switch-button" class="settings-hub-card');
    expect(overlayPatch).not.toContain("desktop-switch-menu-button");
    expect(overlayPatch).toContain("desktopShellBridge()?.requestSwitch()");
    expect(overlayPatch).toContain("当前工作区：${name}");
    expect(overlayPatch).toContain("data-desktop-workspace-name");
    expect(overlayPatch).toContain("workspaceName ? `${workspaceName} · 叙界`");
  });

  it("keeps the loading cover until the initial shelf route is ready", () => {
    const overlayPatch = readFileSync(join(process.cwd(), "runtime-overlay/web.patch"), "utf8");

    expect(overlayPatch).toContain('-  if (!session.csrfToken) document.body.classList.remove("auth-pending");');
    expect(overlayPatch).toContain("auth-pending 由 initializePage 路由完成后才移除");
    expect(overlayPatch).toContain("feature=desktop-route-ready-cover-v1");
  });

  it("releases relationship renderers when leaving the module", () => {
    const overlayPatch = readFileSync(join(process.cwd(), "runtime-overlay/web.patch"), "utf8");

    expect(overlayPatch).toContain("function disposeRelationshipRenderers({ invalidateRequest = true } = {})");
    expect(overlayPatch).toContain("state.relationshipMindMap = null;");
    expect(overlayPatch).toContain("state.relationshipExpandedMap = null;");
    expect(overlayPatch).toContain("state.relationshipGraph = null;");
    expect(overlayPatch).toContain("requestId !== relationshipRenderRequestId");
    expect(overlayPatch).toContain('state.module !== "relationships"');
    expect(overlayPatch).toContain("if (state.module !== module) return;");
  });

  it("shows remote offline download progress in the top bar and opens sync details", () => {
    const overlayPatch = readFileSync(join(process.cwd(), "runtime-overlay/web.patch"), "utf8");

    expect(overlayPatch).toContain('id="desktop-sync-status-button"');
    expect(overlayPatch).toContain('class="topbar-icon-button desktop-sync-status-button hidden"');
    expect(overlayPatch).not.toContain('id="desktop-sync-status-label"');
    expect(overlayPatch).not.toContain("+.desktop-sync-status-button {");
    expect(overlayPatch).toContain("+.desktop-sync-status-icon {");
    expect(overlayPatch).toContain("下载中 ${desktopInitialOfflineDownloadProgress.completed}/${desktopInitialOfflineDownloadProgress.total}");
    expect(overlayPatch).toContain("已离线 ${aggregate.works} 部");
    expect(overlayPatch).toContain('$("#desktop-sync-status-button").addEventListener("click", () => { void openDesktopSyncCenter(); });');
    expect(overlayPatch).toContain('const serverWorks = desktopOfflineMode ? [] : await apiAllPages("/api/works", 100);');
    expect(overlayPatch.match(/feature=desktop-sync-status-v1/g)).toHaveLength(1);
    expect(overlayPatch.match(/feature=desktop-sync-icon-only-v1/g)).toHaveLength(1);
  });

  it("preserves the upstream system administrator account identity UI", () => {
    const overlayPatch = readFileSync(join(process.cwd(), "runtime-overlay/web.patch"), "utf8");

    expect(overlayPatch).toContain("feature=admin-account-identity-v2");
    expect(overlayPatch).toContain("feature=presence-multiple-users-v1");
    expect(overlayPatch).toContain("feature=ai-settings-textarea-font-v1");
    expect(overlayPatch).toContain("feature=ai-usage-year-v1");
    expect(overlayPatch).toContain("feature=semantic-search-rag-label-v1");
    expect(overlayPatch).toContain("feature=ai-skill-slash-menu-v1");
    expect(overlayPatch).toContain("feature=ai-all-message-references-v2");
    expect(overlayPatch).toContain("feature=ai-question-render-recovery-v3");
    expect(overlayPatch).toContain('ai-interactive.js?v=20260915-plan-status-sync-v1');
    expect(overlayPatch.match(/feature=compact-sidebar-directory-v5/g)?.length ?? 0).toBeGreaterThan(0);
    expect(overlayPatch.match(/feature=ai-model-config-dialog-v1/g)?.length ?? 0).toBeGreaterThan(0);
    expect(overlayPatch.match(/feature=system-prompt-override-v3/g)?.length ?? 0).toBeGreaterThan(0);
    expect(overlayPatch).not.toContain("feature=compact-sidebar-directory-v4");
    expect(overlayPatch.match(/feature=task-detail-failure-orange-v1/g)?.length ?? 0).toBeGreaterThan(0);
    expect(overlayPatch).not.toContain('-          <button id="account-button"');
    expect(overlayPatch).not.toContain("-  const isSystemAdmin = session.user.isSystemAdmin === true;");
  });

  it("keeps offline snapshots plaintext and returns local logout to Selector", () => {
    const overlayPatch = readFileSync(join(process.cwd(), "runtime-overlay/web.patch"), "utf8");
    const syncStore = readFileSync(join(process.cwd(), "runtime-overlay/public/desktop-sync-store.js"), "utf8");

    expect(overlayPatch).toContain("globalThis.scriverseDesktopLocalShell?.logout");
    expect(overlayPatch).not.toContain("AES-GCM");
    expect(overlayPatch).not.toContain("加密离线副本");
    expect(syncStore).toContain("return structuredClone(snapshot)");
    expect(syncStore).not.toContain("subtle.encrypt");
    expect(syncStore).not.toContain("subtle.decrypt");
  });

  it("updates Desktop workspace modules when media cache behavior changes", () => {
    const overlayPatch = readFileSync(join(process.cwd(), "runtime-overlay/web.patch"), "utf8");

    expect(overlayPatch).toContain('desktop-workspace.js?v=20261011-desktop-offline-warning-v1');
    expect(overlayPatch).toContain('desktop-offline-api.js?v=20261011-desktop-global-search-v1');
    expect(overlayPatch).toContain("feature=desktop-offline-global-search-v1");
    expect(overlayPatch).toContain("feature=global-search-entry-ctrl-e-v1");
    expect(overlayPatch).not.toContain("diff --git a/public/keyboard-shortcuts.js b/public/keyboard-shortcuts.js");
    expect(existsSync(join(process.cwd(), "runtime-overlay/public/desktop-offline-search.js"))).toBe(true);
  });

  it("只在离线远端工作区提示网络恢复，并允许关闭后留在当前工作区", () => {
    const overlayPatch = readFileSync(join(process.cwd(), "runtime-overlay/web.patch"), "utf8");
    const offlineInstall = overlayPatch.slice(overlayPatch.indexOf("async function enterDesktopOfflineMode()"), overlayPatch.indexOf("async function initializeAuthentication()"));
    const onlineInstall = overlayPatch.slice(overlayPatch.indexOf("applyAuthenticatedUser(session);"), overlayPatch.indexOf("scheduleSystemBootCheck();"));

    expect(overlayPatch).toContain('desktop-network-guidance.js?v=20261005-desktop-offline-network-restore-v1');
    expect(offlineInstall).toContain('mode: "offline"');
    expect(offlineInstall).toContain("installDesktopNetworkGuidance({");
    expect(onlineInstall).not.toContain("installDesktopNetworkGuidance");
    expect(overlayPatch).toContain('id="desktop-network-guidance-toast"');
    expect(overlayPatch).toContain('id="desktop-network-guidance-dismiss"');
    expect(overlayPatch).toContain(">关闭</button>");
    expect(overlayPatch).toContain('id="desktop-network-guidance-switch"');
    expect(overlayPatch).toContain(">返回工作区选择页</button>");
    expect(overlayPatch).toContain("desktop-network-guidance-toast { position: fixed; inset: 0;");
    expect(overlayPatch).toContain("place-items: center");
  });

  it("confirms external website navigation while leaving image resources alone", () => {
    const overlayPatch = readFileSync(join(process.cwd(), "runtime-overlay/web.patch"), "utf8");
    const workspace = readFileSync(join(process.cwd(), "runtime-overlay/public/desktop-workspace.js"), "utf8");

    expect(overlayPatch).toContain("installDesktopExternalUrlPrompt({ bridge: desktopShellBridge(), confirm: confirmToast, notify: toast });");
    expect(workspace).toContain("打开外部网站？");
    expect(workspace).toContain("继续访问");
    expect(workspace).toContain("bridge.openExternalUrl");
    expect(workspace).not.toContain("webRequest");
  });

  it("matches the smaller chapter title in the Desktop editor", () => {
    const overlayPatch = readFileSync(join(process.cwd(), "runtime-overlay/web.patch"), "utf8");

    expect(overlayPatch).toContain("feature=editor-toolbar-compact-v2");
    expect(overlayPatch).not.toContain("font-size: 25px; padding: 0;");
    expect(overlayPatch).not.toContain(".editor-actions { grid-area: actions; display: flex; align-items: center; gap: 8px; }");
    expect(overlayPatch).not.toContain(".editor-view .editor-actions > button { min-height: 32px; padding: 6px 10px; font-size: 11px; }");
  });

  it("keeps the Server blank-line behavior when applying the Desktop overlay", () => {
    const overlayPatch = readFileSync(join(process.cwd(), "runtime-overlay/web.patch"), "utf8");
    const addedLines = overlayPatch
      .split("\n")
      .filter((line) => line.startsWith("+") && !line.startsWith("+++"))
      .join("\n");

    expect(addedLines).not.toContain("collapseChapterInputBlankLines");
    expect(overlayPatch).not.toContain("collapseChapterInputBlankLines");
    expect(overlayPatch).not.toContain("normalizeParagraphSpacing");
    expect(overlayPatch).toContain("本机已保存，等待同步");
    expect(overlayPatch).toContain("feature=editor-blank-lines-preserved-v1");
  });

  it("keeps implementation details out of user-facing Desktop copy", () => {
    const overlayPatch = readFileSync(join(process.cwd(), "runtime-overlay/web.patch"), "utf8");
    const addedLines = overlayPatch
      .split("\n")
      .filter((line) => line.startsWith("+") && !line.startsWith("+++"))
      .join("\n");

    expect(addedLines).not.toContain("30 RPM");
    expect(addedLines).not.toContain("并发 3");
    expect(addedLines).not.toContain("最终 JSON");
    expect(addedLines).not.toContain("浏览器 Cookie");
    expect(addedLines).not.toContain("Bearer 会话");
    expect(addedLines).not.toContain("本地推理");
    expect(addedLines).not.toContain("不经过 Server 供应商");
    expect(addedLines).not.toContain("未运行 Server 一致性守卫");
  });

  it("preserves the Server single-user presence behavior", () => {
    const overlayPatch = readFileSync(join(process.cwd(), "runtime-overlay/web.patch"), "utf8");

    expect(overlayPatch).toContain("feature=presence-multiple-users-v1");
    expect(overlayPatch).not.toContain("function renderPresence()");
    expect(overlayPatch).not.toContain("if (!state.work || groups.length <= 1)");
  });

  it("skips IM initialization and hides the IM entry while offline", () => {
    const overlayPatch = readFileSync(join(process.cwd(), "runtime-overlay/web.patch"), "utf8");

    expect(overlayPatch).toContain("+  if (state.user && !desktopOfflineMode) void imWorkspace.activate()");
    expect(overlayPatch).not.toContain("+  if (state.user) void imWorkspace.activate()");
    expect(overlayPatch).toContain("-  if (state.user) void imWorkspace.activate()");
    expect(overlayPatch).toContain('document.body.classList.add("desktop-offline-active");');
    expect(overlayPatch).toContain('$("#im-open-button").classList.add("hidden");');
  });

  it("enters offline fallback when the shell rejects the auth session with DESKTOP_OFFLINE", () => {
    const overlayPatch = readFileSync(join(process.cwd(), "runtime-overlay/web.patch"), "utf8");

    expect(overlayPatch).toContain('payload?.error?.code === "DESKTOP_OFFLINE"');
    expect(overlayPatch).toContain("+    if (!response.ok && isDesktopWorkspaceRuntime() && await isDesktopOfflineAuthResponse(response)) {");
    expect(overlayPatch).toContain("+      return await enterDesktopOfflineMode();");
    expect(overlayPatch).toContain('if (!response.ok) throw new Error("无法读取登录状态");');
  });
});

import type { TemplateResult } from "lit";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExtensionDialogAnswer, PendingExtensionDialog, SessionActivity, SessionInfo, SessionStatus, SessionTreeSnapshot } from "../api";
import { initialAppState, type AppState, type ClosedExtensionDialog } from "../appState";
import { SessionController } from "../controllers/sessionController";
// Template inspection here is the escape hatch for verifying the chat-view
// dialog callback wiring in a node environment (no DOM harness), mirroring
// PiWebApp.clearQueue.test.ts. See templateInspection.testSupport for the
// proportionality rationale.
import { templateText, templateValueAfterMarker } from "../templateInspection.testSupport";
import { PiWebApp } from "./PiWebApp";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("PiWebApp extension-dialog wiring", () => {
  it("passes dialog state and stable SessionController callbacks through to chat-view", () => {
    const app = createApp();
    const state = stateWithDialogs();
    setAppState(app, state);
    const controller = appSessionController(app);
    const answerDialog = vi.spyOn(controller, "answerDialog").mockResolvedValue(undefined);
    const cancelDialog = vi.spyOn(controller, "cancelDialog").mockResolvedValue(undefined);
    const dismissClosedDialog = vi.spyOn(controller, "dismissClosedDialog").mockReturnValue(undefined);

    const firstRender = renderChatView(app, state);
    const secondRender = renderChatView(app, state);
    const onAnswer = templateDialogCallback(firstRender, ".onAnswerDialog=");
    const onCancel = templateDialogCallback(firstRender, ".onCancelDialog=");
    const onDismiss = templateDialogCallback(firstRender, ".onDismissClosedDialog=");

    expect(templateValueAfterMarker(firstRender, ".pendingDialogs=")).toBe(state.pendingDialogs);
    expect(templateValueAfterMarker(firstRender, ".closedDialogs=")).toBe(state.closedDialogs);
    expect(templateDialogCallback(secondRender, ".onAnswerDialog=")).toBe(onAnswer);
    expect(templateDialogCallback(secondRender, ".onCancelDialog=")).toBe(onCancel);
    expect(templateDialogCallback(secondRender, ".onDismissClosedDialog=")).toBe(onDismiss);

    onAnswer("dlg-1", true);
    onCancel("dlg-2");
    onDismiss("dlg-0");
    expect(answerDialog).toHaveBeenCalledWith("dlg-1", true);
    expect(cancelDialog).toHaveBeenCalledWith("dlg-2");
    expect(dismissClosedDialog).toHaveBeenCalledWith("dlg-0");
  });
  it("partitions tagged tree dialogs from generic ChatView dialogs", () => {
    const app = createApp();
    const state = stateWithDialogs();
    state.treeDialog = treeSnapshot();
    const base = state.pendingDialogs[0];
    if (base === undefined) throw new Error("Expected pending dialog");
    const generic = { ...base, dialogId: "generic" };
    const owned = { ...base, dialogId: "owned", treeNavigationId: "tree-1" };
    state.pendingDialogs = [owned, generic];
    setAppState(app, state);

    const navigatorTemplate = renderTreeNavigator(app, state);
    if (navigatorTemplate === null) throw new Error("Expected tree navigator template");
    expect(templateValueAfterMarker(renderChatView(app, state), ".pendingDialogs=")).toEqual([generic]);
    expect(templateValueAfterMarker(navigatorTemplate, ".pendingDialogs=")).toEqual([owned]);
  });

  it("keeps tagged dialogs in ChatView when the tree page is absent and uses the legacy overlay only for untagged records", () => {
    const app = createApp();
    const state = stateWithDialogs();
    const base = state.pendingDialogs[0];
    if (base === undefined) throw new Error("Expected pending dialog");
    const tagged = { ...base, dialogId: "tagged", treeNavigationId: "tree-1" };
    state.pendingDialogs = [tagged];
    setAppState(app, state);

    expect(templateValueAfterMarker(renderChatView(app, state), ".pendingDialogs=")).toEqual([tagged]);
    expect(renderTreeNavigator(app, state)).toBeNull();

    state.treeDialog = treeSnapshot();
    state.activity = legacyTreeNavigationActivity();
    const legacy = { ...tagged, dialogId: "legacy" };
    Reflect.deleteProperty(legacy, "treeNavigationId");
    state.pendingDialogs = [legacy];
    const overlay = renderTreeOverlay(app, state);
    if (overlay === null) throw new Error("Expected tree compatibility overlay");
    expect(templateText(overlay)).toContain("legacy");
  });

  it("keeps an untagged dialog in ChatView while merely browsing the tree", () => {
    const app = createApp();
    const state = stateWithDialogs();
    state.treeDialog = treeSnapshot();
    state.activity = { sessionId: "session-1", phase: "idle", label: "session tree navigated", at: "2026-07-27T10:00:00.000Z" };
    setAppState(app, state);

    const chatDialogs = templateValueAfterMarker(renderChatView(app, state), ".pendingDialogs=");
    expect(chatDialogs).toEqual(state.pendingDialogs);
    expect(renderTreeOverlay(app, state)).toBeNull();
  });
});

type RenderChatView = (this: PiWebApp, state: AppState, session: SessionInfo) => TemplateResult;
type RenderTreeNavigator = (this: PiWebApp, state: AppState) => TemplateResult | null;
type DialogCallback = (dialogId: string, value?: ExtensionDialogAnswer) => void;

function createApp(): PiWebApp {
  const storage = {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
  };
  vi.stubGlobal("window", { location: { search: "" }, localStorage: storage });
  return new PiWebApp();
}

function stateWithDialogs(): AppState {
  const session: SessionInfo = {
    id: "session-1",
    cwd: "/repo",
    path: "/repo/session-1.jsonl",
    created: "2026-07-27T00:00:00.000Z",
    modified: "2026-07-27T00:00:00.000Z",
    messageCount: 1,
    firstMessage: "hello",
  };
  const open: PendingExtensionDialog = {
    dialogId: "dlg-1",
    kind: "confirm",
    title: "Allow file writes?",
    askedAt: "2026-07-27T10:00:00.000Z",
    runScoped: false,
  };
  const closed: ClosedExtensionDialog = {
    dialog: { ...open, dialogId: "dlg-0", title: "Allow reads?" },
    reason: "answered",
    answer: true,
  };
  return {
    ...initialAppState(),
    selectedSession: session,
    status: dialogStatus(),
    pendingDialogs: [open],
    closedDialogs: [closed],
  };
}

function dialogStatus(): SessionStatus {
  return {
    sessionId: "session-1",
    isStreaming: false,
    isCompacting: false,
    isBashRunning: false,
    pendingMessageCount: 0,
    queuedMessages: [],
    tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    cost: 0,
  };
}

function legacyTreeNavigationActivity(): SessionActivity {
  return { sessionId: "session-1", phase: "active", label: "navigating session tree", at: "2026-07-27T10:00:00.000Z" };
}

function setAppState(app: PiWebApp, state: AppState): void {
  if (!Reflect.set(app, "state", state)) throw new Error("Could not set PiWebApp state");
}

function appSessionController(app: PiWebApp): SessionController {
  const controller: unknown = Reflect.get(app, "sessions");
  if (!(controller instanceof SessionController)) throw new Error("PiWebApp SessionController was unavailable");
  return controller;
}

function renderChatView(app: PiWebApp, state: AppState): TemplateResult {
  const method: unknown = Reflect.get(app, "renderChatView");
  if (!isRenderChatView(method)) throw new Error("PiWebApp.renderChatView is not callable");
  const session = state.selectedSession;
  if (session === undefined) throw new Error("Expected a selected session");
  return method.call(app, state, session);
}

function renderTreeNavigator(app: PiWebApp, state: AppState): TemplateResult | null {
  const method: unknown = Reflect.get(app, "renderSessionTreeNavigator");
  if (!isRenderTreeNavigator(method)) throw new Error("PiWebApp.renderSessionTreeNavigator is not callable");
  return method.call(app, state);
}

function renderTreeOverlay(app: PiWebApp, state: AppState): TemplateResult | null {
  const method: unknown = Reflect.get(app, "renderTreeExtensionDialogOverlay");
  if (!isRenderTreeNavigator(method)) throw new Error("PiWebApp.renderTreeExtensionDialogOverlay is not callable");
  return method.call(app, state);
}

function isRenderTreeNavigator(value: unknown): value is RenderTreeNavigator {
  return typeof value === "function";
}

function treeSnapshot(): SessionTreeSnapshot {
  return { nodes: [], activeLeafId: null, activePathIds: [] };
}

function isRenderChatView(value: unknown): value is RenderChatView {
  return typeof value === "function";
}

function templateDialogCallback(template: TemplateResult, marker: string): DialogCallback {
  const value = templateValueAfterMarker(template, marker);
  if (!isDialogCallback(value)) throw new Error(`Expected callback after ${marker}`);
  return value;
}

function isDialogCallback(value: unknown): value is DialogCallback {
  return typeof value === "function";
}

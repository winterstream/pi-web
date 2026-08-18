// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  PendingAskUser,
  PendingExtensionDialog,
  SessionInfo,
  SessionTreeSnapshot,
} from "../api";
import {
  initialAppState,
  type AppState,
  type ClosedExtensionDialog,
} from "../appState";
import { SessionController } from "../controllers/sessionController";
import { ChatView } from "./ChatView";
import { ExtensionDialogCard } from "./ExtensionDialogCard";
import { ModalSurface } from "./ModalSurface";
import { PiWebApp } from "./PiWebApp";
import { PromptEditor } from "./PromptEditor";
import { SessionTreeNavigator } from "./SessionTreeNavigator";

let originalCreateEditor: unknown;
afterEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
  sessionStorage.clear();
  if (typeof originalCreateEditor === "function")
    Reflect.set(PromptEditor.prototype, "createEditor", originalCreateEditor);
  originalCreateEditor = undefined;
  vi.restoreAllMocks();
});

describe("PiWebApp tree extension dialog composition", () => {
  it("renders an owned dialog inline in the composed tree navigator", async () => {
    const { app, controller } = mountApp({
      treeDialog: treeSnapshot(),
      pendingDialogs: [openDialog({ treeNavigationId: "tree-1" })],
    });
    const answerDialog = vi.spyOn(controller, "answerDialog").mockResolvedValue(undefined);
    await app.updateComplete;
    const root = requiredElement(app.shadowRoot, "PiWebApp shadow root");
    const navigator = requiredElement(root.querySelector<SessionTreeNavigator>("session-tree-navigator"), "tree navigator");
    await Promise.all([app.updateComplete, navigator.updateComplete]);

    const card = requiredElement(
      navigator.shadowRoot?.querySelector<ExtensionDialogCard>(".inline-extension-dialog extension-dialog-card"),
      "inline tree dialog card",
    );
    expect(card.dialog?.treeNavigationId).toBe("tree-1");
    expect(root.querySelector("modal-surface[data-modal-host='tree-extension-dialog']")).toBeNull();
    const chat = requiredElement(root.querySelector<ChatView>("chat-view"), "chat view");
    await chat.updateComplete;
    expect(chat.shadowRoot?.querySelector(".open-dialog-card")).toBeNull();

    const answer = requiredElement(card.shadowRoot?.querySelector<HTMLButtonElement>(".primary-action"), "dialog answer button");
    answer.click();
    await Promise.resolve();
    expect(answerDialog).toHaveBeenCalledWith("tree-dialog", true);
  });

  it("renders the promoted dialog above the tree and answers through SessionController", async () => {
    const { app, controller } = mountApp({
      treeDialog: treeSnapshot(),
      activity: legacyTreeNavigationActivity(),
      pendingDialogs: [openDialog()],
      closedDialogs: [closedDialog()],
    });
    const answerDialog = vi
      .spyOn(controller, "answerDialog")
      .mockResolvedValue(undefined);
    const { navigator, treeSurface, overlay, card, chat } =
      await settleTreeDialog(app);

    expect(overlay).toBeInstanceOf(ModalSurface);
    expect(treeSurface).toBeInstanceOf(ModalSurface);
    expect(overlay.getAttribute("data-modal-host")).toBe(
      "tree-extension-dialog"
    );
    expect(overlay.getAttribute("data-dialog-id")).toBe("tree-dialog");
    expect(
      overlay.shadowRoot
        ?.querySelector("[role='dialog']")
        ?.getAttribute("aria-modal")
    ).toBe("true");
    expect(
      treeSurface.shadowRoot
        ?.querySelector("[role='dialog']")
        ?.getAttribute("aria-modal")
    ).toBe("false");
    expect(
      treeSurface.shadowRoot
        ?.querySelector("[role='dialog']")
        ?.getAttribute("aria-hidden")
    ).toBe("true");
    expect(navigator.shadowRoot?.querySelector("[role='tree']")).not.toBeNull();
    expect(card.shadowRoot?.textContent).toContain("Allow rewind?");
    expect(card.shadowRoot?.textContent).toContain(
      "The extension needs a choice."
    );
    expect(chat.shadowRoot?.querySelector(".open-dialog-card")).toBeNull();
    expect(
      chat.shadowRoot?.querySelector(".closed-dialog-card")
    ).not.toBeNull();

    const answer = requiredElement(
      card.shadowRoot?.querySelector<HTMLButtonElement>(".primary-action"),
      "dialog answer button"
    );
    answer.click();
    await Promise.resolve();
    expect(answerDialog).toHaveBeenCalledWith("tree-dialog", true);
  });

  const replacementDialogCases = [
    {
      label: "confirm",
      dialog: {
        dialogId: "tree-confirm",
        title: "Confirm the rewind",
        message: "The selected option is ready.",
      },
    },
    {
      label: "input",
      dialog: {
        dialogId: "tree-input",
        kind: "input",
        title: "Add a note",
        placeholder: "Optional",
      },
    },
  ] as const;

  it.each(replacementDialogCases)(
    "re-enters focus when a queued $label dialog changes the reused surface",
    async ({ dialog }) => {
      const { app, state } = mountApp({
        treeDialog: treeSnapshot(),
        activity: legacyTreeNavigationActivity(),
        pendingDialogs: [
          openDialog({
            dialogId: "tree-select",
            kind: "select",
            title: "Choose a rewind option",
            options: ["Keep current files"],
          }),
        ],
      });
      const { overlay, card } = await settleTreeDialog(app);
      const firstOption = requiredElement(
        card.shadowRoot?.querySelector<HTMLButtonElement>(".option-button"),
        "first dialog option"
      );
      firstOption.focus();
      expect(activeElementInComposedTree()).toBe(firstOption);

      if (!Reflect.set(app, "state", {
        ...state,
        pendingDialogs: [openDialog(dialog)],
      })) throw new Error("Could not update PiWebApp state");
      app.requestUpdate();
      const replacementCard = requiredElement(
        overlay.querySelector<ExtensionDialogCard>("extension-dialog-card"),
        "reused dialog card"
      );
      await Promise.all([
        app.updateComplete,
        overlay.updateComplete,
        replacementCard.updateComplete,
      ]);
      await Promise.resolve();

      expect(overlay.getAttribute("data-dialog-id")).toBe(dialog.dialogId);
      expect(replacementCard.shadowRoot?.textContent).toContain(dialog.title);
      expect(activeElementInComposedTree()).toBe(
        overlay.shadowRoot?.querySelector("[role='dialog']")
      );
    }
  );

  it("gives the promoted dialog its own overflow so long content keeps actions reachable", async () => {
    const { app } = mountApp({
      treeDialog: treeSnapshot(),
      activity: legacyTreeNavigationActivity(),
      pendingDialogs: [openDialog({
        kind: "select",
        title: "Choose a rewind option",
        options: Array.from({ length: 40 }, (_, index) => `Option ${String(index + 1)}`),
      })],
    });
    const { card } = await settleTreeDialog(app);

    expect(card.shadowRoot?.querySelectorAll(".option-button")).toHaveLength(40);
    expect(card.shadowRoot?.querySelector("footer .secondary-action")).not.toBeNull();
  });
  it("keeps the promoted dialog cancellation actionable with its identity", async () => {
    const { app, controller } = mountApp({
      treeDialog: treeSnapshot(),
      activity: legacyTreeNavigationActivity(),
      pendingDialogs: [openDialog()],
    });
    const cancelDialog = vi
      .spyOn(controller, "cancelDialog")
      .mockResolvedValue(undefined);
    const { card } = await settleTreeDialog(app);

    const cancel = requiredElement(
      card.shadowRoot?.querySelector<HTMLButtonElement>(
        "button.secondary-action"
      ),
      "dialog cancel button"
    );
    cancel.click();
    await Promise.resolve();
    expect(cancelDialog).toHaveBeenCalledWith("tree-dialog");
  });

  it("keeps an ordinary pending ask in ChatView when the tree is inactive", async () => {
    const { app } = mountApp({ pendingAsk: ordinaryAsk() });
    await app.updateComplete;
    const root = requiredElement(app.shadowRoot, "PiWebApp shadow root");
    const chat = requiredElement(
      root.querySelector<ChatView>("chat-view"),
      "chat view"
    );
    await chat.updateComplete;

    expect(
      root.querySelector(
        "modal-surface[data-modal-host='tree-extension-dialog']"
      )
    ).toBeNull();
    expect(chat.shadowRoot?.querySelector("ask-user-card")).not.toBeNull();
  });
});

function mountApp(
  overrides: Partial<
    Pick<
      AppState,
      "treeDialog" | "pendingDialogs" | "closedDialogs" | "pendingAsk" | "activity"
    >
  >
): { app: PiWebApp; controller: SessionController; state: AppState } {
  if (originalCreateEditor === undefined) {
    originalCreateEditor = Reflect.get(PromptEditor.prototype, "createEditor");
    if (!Reflect.set(PromptEditor.prototype, "createEditor", () => undefined))
      throw new Error("Could not stub prompt editor creation");
  }
  const app = new PiWebApp();
  stubStartupBoundaries(app);
  const session = sessionInfo();
  const state: AppState = {
    ...initialAppState(),
    selectedSession: session,
    sessions: [session],
    ...overrides,
  };
  if (!Reflect.set(app, "state", state))
    throw new Error("Could not set PiWebApp state");
  document.body.append(app);
  const controller: unknown = Reflect.get(app, "sessions");
  if (!(controller instanceof SessionController))
    throw new Error("PiWebApp SessionController was unavailable");
  return { app, controller, state };
}

function stubStartupBoundaries(app: PiWebApp): void {
  const noOp = () => undefined;
  for (const name of [
    "connectRealtime",
    "loadClientConfig",
    "ensureGatewayPluginsLoaded",
    "syncSessionUnreadMachines",
    "schedulePiWebStatusRefresh",
  ]) {
    if (!Reflect.set(app, name, noOp))
      throw new Error(`Could not replace PiWebApp.${name}`);
  }
  if (!Reflect.set(app, "loadProjectsAndRestoreRoute", () => Promise.resolve()))
    throw new Error("Could not replace PiWebApp.loadProjectsAndRestoreRoute");
}

async function settleTreeDialog(app: PiWebApp): Promise<{
  navigator: SessionTreeNavigator;
  treeSurface: ModalSurface;
  overlay: ModalSurface;
  card: ExtensionDialogCard;
  chat: ChatView;
}> {
  await app.updateComplete;
  const root = requiredElement(app.shadowRoot, "PiWebApp shadow root");
  const navigator = requiredElement(
    root.querySelector<SessionTreeNavigator>("session-tree-navigator"),
    "tree navigator"
  );
  const treeSurface = requiredElement(
    navigator.shadowRoot?.querySelector<ModalSurface>("modal-surface"),
    "tree modal surface"
  );
  const overlay = requiredElement(
    root.querySelector<ModalSurface>(
      "modal-surface[data-modal-host='tree-extension-dialog']"
    ),
    "tree dialog overlay"
  );
  const card = requiredElement(
    overlay.querySelector<ExtensionDialogCard>("extension-dialog-card"),
    "promoted dialog card"
  );
  const chat = requiredElement(
    root.querySelector<ChatView>("chat-view"),
    "chat view"
  );
  const promptEditor = requiredElement(
    root.querySelector<PromptEditor>("prompt-editor"),
    "prompt editor"
  );
  await Promise.all([
    app.updateComplete,
    navigator.updateComplete,
    treeSurface.updateComplete,
    overlay.updateComplete,
    card.updateComplete,
    chat.updateComplete,
    promptEditor.updateComplete,
  ]);
  return { navigator, treeSurface, overlay, card, chat };
}

function activeElementInComposedTree(): Element | null {
  let active: Element | null = document.activeElement;
  while (active instanceof HTMLElement && active.shadowRoot?.activeElement instanceof Element) {
    active = active.shadowRoot.activeElement;
  }
  return active;
}

function sessionInfo(): SessionInfo {
  return {
    id: "session-1",
    cwd: "/repo",
    path: "/repo/session-1.jsonl",
    created: "2026-07-27T00:00:00.000Z",
    modified: "2026-07-27T00:00:00.000Z",
    messageCount: 2,
    firstMessage: "hello",
  };
}

function legacyTreeNavigationActivity(): AppState["activity"] {
  return { sessionId: "session-1", phase: "active", label: "navigating session tree", at: "2026-07-27T10:00:00.000Z" };
}

function openDialog(overrides: Partial<PendingExtensionDialog> = {}): PendingExtensionDialog {
  return {
    dialogId: "tree-dialog",
    kind: "confirm",
    title: "Allow rewind?",
    message: "The extension needs a choice.",
    askedAt: "2026-07-27T10:00:00.000Z",
    runScoped: true,
    ...overrides,
  };
}

function closedDialog(): ClosedExtensionDialog {
  return {
    dialog: {
      ...openDialog(),
      dialogId: "closed-dialog",
      title: "Earlier choice",
    },
    reason: "answered",
    answer: false,
  };
}

function ordinaryAsk(): PendingAskUser {
  return {
    askId: "ask-open",
    askedAt: "2026-07-27T10:00:00.000Z",
    questions: [
      {
        id: "editor",
        question: "Which editor?",
        options: [{ value: "vim", label: "Vim" }],
      },
    ],
  };
}

function treeSnapshot(): SessionTreeSnapshot {
  return {
    nodes: [
      { id: "root", parentId: null, kind: "user", summary: "Initial prompt" },
      {
        id: "side",
        parentId: "root",
        kind: "assistant",
        summary: "Side branch",
      },
    ],
    activeLeafId: "side",
    activePathIds: ["root", "side"],
  };
}

function requiredElement<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined)
    throw new Error(`Expected ${label}`);
  return value;
}

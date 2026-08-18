import { LitElement, html, render as litRender } from "lit";
import type { ChatContentRendering } from "../formatting/contentRendering";
import { customElement, property } from "lit/decorators.js";
import { unsafeHTML } from "lit/directives/unsafe-html.js";
import { writeClipboardText } from "../clipboard";
import { toSafeMarkdownHtml } from "../formatting/markdown";
import type { MarkdownWorkspaceContext, WorkspaceFileOpenRequest } from "../formatting/workspaceLinks";
import { resolveCodeBlockRenderer, type CodeBlockRendererResolver } from "../plugins/codeBlockRenderers";
import type { CodeBlockRenderContext } from "../plugins/types";
import { formattedTextStyles } from "./shared";

@customElement("formatted-text")
export class FormattedText extends LitElement {
  @property() text = "";
  @property() intentKey: string | undefined;
  @property({ attribute: false }) contentRendering: ChatContentRendering | undefined;
  @property() machineId = "local";
  @property({ attribute: false }) workspaceContext: MarkdownWorkspaceContext | undefined;
  @property({ attribute: false }) codeBlockRendererResolver: CodeBlockRendererResolver = resolveCodeBlockRenderer;

  override render() {
    const content = this.contentRendering?.renderMarkdown({
      text: this.text,
      machineId: this.workspaceContext?.machineId ?? this.machineId,
      toSafeHtml: (text) => toSafeMarkdownHtml(text, this.workspaceContext, this.intentKey),
    }, this.intentKey) ?? unsafeHTML(toSafeMarkdownHtml(this.text, this.workspaceContext, this.intentKey));
    return html`<div class="formatted" dir="auto" @click=${this.onFormattedClick}>${content}</div>`;
  }

  override updated(): void {
    this.enhanceCodeBlocks();
  }

  private enhanceCodeBlocks(): void {
    this.renderRoot.querySelectorAll("pre").forEach((preElement) => {
      if (!(preElement instanceof HTMLPreElement) || preElement.parentElement?.classList.contains("code-block-wrapper") === true) return;
      const code = preElement.querySelector("code");
      if (!(code instanceof HTMLElement)) return;

      const langMatch = /\blanguage-([^\s]+)/iu.exec(code.className);
      const language = langMatch?.[1]?.toLowerCase() ?? "";
      const renderer = language !== "" ? this.codeBlockRendererResolver(language) : undefined;

      const wrapper = document.createElement("div");
      wrapper.className = "code-block-wrapper";

      if (renderer !== undefined) {
        wrapper.classList.add("custom-code-block");
        wrapper.dataset["language"] = language;

        const header = document.createElement("div");
        header.className = "code-block-header";

        const titleGroup = document.createElement("div");
        titleGroup.className = "code-block-title-group";

        const langLabel = document.createElement("span");
        langLabel.className = "code-block-lang-label";
        langLabel.textContent = language;
        titleGroup.append(langLabel);

        const viewToggle = document.createElement("div");
        viewToggle.className = "code-block-view-toggle";
        viewToggle.setAttribute("role", "group");
        viewToggle.setAttribute("aria-label", "View mode");

        const previewBtn = document.createElement("button");
        previewBtn.type = "button";
        previewBtn.className = "code-block-view-btn active";
        previewBtn.textContent = "Preview";
        previewBtn.dataset["view"] = "preview";
        previewBtn.setAttribute("aria-pressed", "true");

        const sourceBtn = document.createElement("button");
        sourceBtn.type = "button";
        sourceBtn.className = "code-block-view-btn";
        sourceBtn.textContent = "Source";
        sourceBtn.dataset["view"] = "source";
        sourceBtn.setAttribute("aria-pressed", "false");

        viewToggle.append(previewBtn, sourceBtn);
        titleGroup.append(viewToggle);

        const actions = document.createElement("div");
        actions.className = "code-block-actions";
        const copyButton = this.createCopyButton();
        actions.append(copyButton);

        header.append(titleGroup, actions);

        const previewContainer = document.createElement("div");
        previewContainer.className = "code-block-preview";
        previewContainer.setAttribute("role", "region");
        previewContainer.setAttribute("aria-label", `${language} preview`);

        preElement.style.display = "none";
        preElement.before(wrapper);
        wrapper.append(header, previewContainer, preElement);

        this.renderCustomCodeBlock(renderer, language, code.textContent, previewContainer);
      } else {
        const button = this.createCopyButton();
        preElement.before(wrapper);
        wrapper.append(preElement, button);
      }
    });
  }

  private renderCustomCodeBlock(
    renderer: NonNullable<ReturnType<CodeBlockRendererResolver>>,
    language: string,
    rawCode: string,
    container: HTMLElement,
  ): void {
    try {
      const context: CodeBlockRenderContext = {
        language,
        code: rawCode,
        host: {
          requestRender: () => {
            this.requestUpdate();
          },
        },
      };
      const result = renderer.render(context);
      if (result instanceof HTMLElement || result instanceof SVGElement) {
        container.replaceChildren(result);
      } else {
        litRender(result, container);
      }
    } catch (error) {
      const errorDiv = document.createElement("div");
      errorDiv.className = "code-block-error";
      errorDiv.textContent = error instanceof Error ? error.message : String(error);
      container.replaceChildren(errorDiv);
    }
  }

  private createCopyButton(): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "code-copy-button";
    button.title = "Copy code block";
    button.setAttribute("aria-label", "Copy code block");
    const icon = document.createElement("span");
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = "⧉";
    button.append(icon);
    return button;
  }

  private readonly onFormattedClick = (event: MouseEvent): void => {
    if (!(event.target instanceof Element)) return;
    const anchor = event.target.closest("a[data-workspace-file]");
    if (anchor instanceof HTMLAnchorElement && this.workspaceContext !== undefined
      && !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
      && (!anchor.target || anchor.target === "_self")) {
      const path = anchor.getAttribute("data-workspace-file");
      if (path !== null) {
        const request = new CustomEvent<WorkspaceFileOpenRequest>("workspace-file-open", {
          detail: { ...this.workspaceContext, path }, bubbles: true, composed: true, cancelable: true,
        });
        if (!this.dispatchEvent(request)) event.preventDefault();
      }
      return;
    }

    const viewBtn = event.target.closest(".code-block-view-btn");
    if (viewBtn instanceof HTMLButtonElement) {
      const wrapper = viewBtn.closest(".code-block-wrapper");
      if (!(wrapper instanceof HTMLElement)) return;
      const targetView = viewBtn.dataset["view"];
      const previewContainer = wrapper.querySelector(".code-block-preview");
      const preElement = wrapper.querySelector("pre");
      if (!(previewContainer instanceof HTMLElement) || !(preElement instanceof HTMLElement)) return;

      const toggleButtons = wrapper.querySelectorAll(".code-block-view-btn");
      toggleButtons.forEach((btn) => {
        if (btn instanceof HTMLButtonElement) {
          const isActive = btn === viewBtn;
          btn.classList.toggle("active", isActive);
          btn.setAttribute("aria-pressed", isActive ? "true" : "false");
        }
      });

      if (targetView === "source") {
        previewContainer.style.display = "none";
        preElement.style.display = "block";
      } else {
        previewContainer.style.display = "block";
        preElement.style.display = "none";
      }
      return;
    }
    const button = event.target.closest(".code-copy-button");
    if (!(button instanceof HTMLButtonElement)) return;
    const wrapper = button.closest(".code-block-wrapper");
    if (!(wrapper instanceof HTMLElement)) return;
    const code = wrapper.querySelector("pre code");
    if (!(code instanceof HTMLElement)) return;
    void this.copyCode(code.textContent, button);
  };

  private async copyCode(text: string, button: HTMLButtonElement): Promise<void> {
    const copied = await writeClipboardText(text);
    this.setCopyButtonState(button, copied ? "copied" : "failed");
    window.setTimeout(() => {
      this.setCopyButtonState(button, "idle");
    }, 1200);
  }

  private setCopyButtonState(button: HTMLButtonElement, state: "idle" | "copied" | "failed"): void {
    const icon = button.querySelector("span");
    if (icon !== null) icon.textContent = state === "copied" ? "✓" : "⧉";
    const label = state === "copied" ? "Copied code block" : state === "failed" ? "Failed to copy code block" : "Copy code block";
    button.title = label;
    button.setAttribute("aria-label", label);
  }

  static override styles = formattedTextStyles;
}


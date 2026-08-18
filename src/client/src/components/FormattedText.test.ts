// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";
import { html } from "lit";
import { FormattedText } from "./FormattedText";
import type { CodeBlockRenderContext, QualifiedCodeBlockRendererContribution } from "../plugins/types";

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("formatted-text", () => {
  it("renders plain markdown and standard code blocks with copy buttons", async () => {
    const element = new FormattedText();
    element.text = "Hello world\n\n```ts\nconst x = 42;\n```";
    document.body.append(element);
    await element.updateComplete;

    const wrapper = element.shadowRoot?.querySelector(".code-block-wrapper");
    expect(wrapper).not.toBeNull();
    expect(wrapper?.classList.contains("custom-code-block")).toBe(false);

    const copyBtn = wrapper?.querySelector(".code-copy-button");
    expect(copyBtn).not.toBeNull();
    expect(copyBtn?.getAttribute("aria-label")).toBe("Copy code block");

    const code = wrapper?.querySelector("pre code");
    expect(code?.textContent.trim()).toBe("const x = 42;");
  });

  it("enhances recognized code blocks with custom renderer and preview/source view toggle", async () => {
    const mockRenderer: QualifiedCodeBlockRendererContribution = {
      id: "test:mermaid",
      pluginId: "test",
      localId: "mermaid",
      languages: ["mermaid"],
      render: ({ code }: CodeBlockRenderContext) => html`<div class="rendered-diagram">Rendered: ${code.trim()}</div>`,
    };

    const element = new FormattedText();
    element.codeBlockRendererResolver = (lang) => (lang === "mermaid" ? mockRenderer : undefined);
    element.text = "# Architecture\n\n```mermaid\nflowchart TD\n  A --> B\n```";
    document.body.append(element);
    await element.updateComplete;

    const wrapper = element.shadowRoot?.querySelector(".code-block-wrapper.custom-code-block");
    expect(wrapper).not.toBeNull();
    expect(wrapper?.getAttribute("data-language")).toBe("mermaid");

    const header = wrapper?.querySelector(".code-block-header");
    expect(header).not.toBeNull();
    expect(header?.querySelector(".code-block-lang-label")?.textContent).toBe("mermaid");

    const previewBtn = header?.querySelector<HTMLButtonElement>('.code-block-view-btn[data-view="preview"]');
    const sourceBtn = header?.querySelector<HTMLButtonElement>('.code-block-view-btn[data-view="source"]');
    expect(previewBtn).not.toBeNull();
    expect(sourceBtn).not.toBeNull();
    expect(previewBtn?.getAttribute("aria-pressed")).toBe("true");
    expect(sourceBtn?.getAttribute("aria-pressed")).toBe("false");

    const previewContainer = wrapper?.querySelector<HTMLElement>(".code-block-preview");
    const preElement = wrapper?.querySelector<HTMLElement>("pre");
    expect(previewContainer).not.toBeNull();
    expect(preElement).not.toBeNull();
    expect(previewContainer?.style.display).not.toBe("none");
    expect(preElement?.style.display).toBe("none");

    const diagram = previewContainer?.querySelector(".rendered-diagram");
    expect(diagram?.textContent).toBe("Rendered: flowchart TD\n  A --> B");

    // Click Source view button
    sourceBtn?.click();
    expect(previewContainer?.style.display).toBe("none");
    expect(preElement?.style.display).toBe("block");
    expect(previewBtn?.getAttribute("aria-pressed")).toBe("false");
    expect(sourceBtn?.getAttribute("aria-pressed")).toBe("true");

    // Click Preview view button
    previewBtn?.click();
    expect(previewContainer?.style.display).toBe("block");
    expect(preElement?.style.display).toBe("none");
    expect(previewBtn?.getAttribute("aria-pressed")).toBe("true");
    expect(sourceBtn?.getAttribute("aria-pressed")).toBe("false");
  });

  it("handles render errors gracefully in custom code block preview", async () => {
    const failingRenderer: QualifiedCodeBlockRendererContribution = {
      id: "test:failing",
      pluginId: "test",
      localId: "failing",
      languages: ["mermaid"],
      render: () => {
        throw new Error("Syntax error in diagram definition");
      },
    };

    const element = new FormattedText();
    element.codeBlockRendererResolver = (lang) => (lang === "mermaid" ? failingRenderer : undefined);
    element.text = "```mermaid\ninvalid diagram syntax\n```";
    document.body.append(element);
    await element.updateComplete;

    const previewContainer = element.shadowRoot?.querySelector(".code-block-preview");
    expect(previewContainer).not.toBeNull();
    const error = previewContainer?.querySelector(".code-block-error");
    expect(error?.textContent).toBe("Syntax error in diagram definition");
  });

  it("supports HTMLElement returns from custom renderers", async () => {
    const domRenderer: QualifiedCodeBlockRendererContribution = {
      id: "test:dom",
      pluginId: "test",
      localId: "dom",
      languages: ["svgchart"],
      render: ({ code }: CodeBlockRenderContext) => {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("data-test", code.trim());
        return svg;
      },
    };

    const element = new FormattedText();
    element.codeBlockRendererResolver = (lang) => (lang === "svgchart" ? domRenderer : undefined);
    element.text = "```svgchart\nchart-data\n```";
    document.body.append(element);
    await element.updateComplete;

    const svg = element.shadowRoot?.querySelector(".code-block-preview svg");
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute("data-test")).toBe("chart-data");
  });

  it("passes exact diagram source to renderer for session diagrams", async () => {
    let capturedCode = "";
    const mermaidRenderer: QualifiedCodeBlockRendererContribution = {
      id: "mermaid:mermaid",
      pluginId: "mermaid",
      localId: "mermaid",
      languages: ["mermaid", "mmd"],
      render: ({ code }: CodeBlockRenderContext) => {
        capturedCode = code;
        return html`<div class="mermaid-output">Diagram</div>`;
      },
    };

    const diagramText = `flowchart TD
    WA[Authorized WhatsApp source] --> IN[Authenticated ingress]
    IN --> DB[(Durable append-only inbox)]
    DB --> N[Normalizer and strict intent compiler]`;

    const element = new FormattedText();
    element.codeBlockRendererResolver = (lang) => (lang === "mermaid" ? mermaidRenderer : undefined);
    element.text = `## Target architecture\n\n\`\`\`mermaid\n${diagramText}\n\`\`\``;
    document.body.append(element);
    await element.updateComplete;

    expect(capturedCode.trim()).toBe(diagramText.trim());
    const preview = element.shadowRoot?.querySelector(".code-block-preview .mermaid-output");
    expect(preview).not.toBeNull();
  });
});


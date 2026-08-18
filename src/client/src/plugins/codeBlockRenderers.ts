import type { QualifiedCodeBlockRendererContribution } from "./types";

export type CodeBlockRendererResolver = (language: string) => QualifiedCodeBlockRendererContribution | undefined;

let activeResolver: CodeBlockRendererResolver = () => undefined;

export function setCodeBlockRendererResolver(resolver: CodeBlockRendererResolver): void {
  activeResolver = resolver;
}

export function resolveCodeBlockRenderer(language: string): QualifiedCodeBlockRendererContribution | undefined {
  return activeResolver(language);
}

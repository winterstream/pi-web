import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/**
 * E2E fixture that keeps /tree parked across two sequential extension dialogs.
 * The long select content also exercises the browser's constrained overlay.
 *
 * Load explicitly with `pi -e ./test-fixtures/tree-dialog-e2e.ts`; do not place
 * this fixture in an auto-discovered `.pi/extensions` directory.
 */
export default function treeDialogE2eExtension(pi: ExtensionAPI): void {
  const rewindOptions = [
    ...Array.from(
      { length: 23 },
      (_, index) =>
        `Keep current files and review rewind option ${String(
          index + 1
        )} before continuing`
    ),
    "Cancel navigation",
  ];

  pi.on("session_before_tree", async (_event, ctx) => {
    if (!ctx.hasUI) return;

    const choice = await ctx.ui.select("jj rewind options", rewindOptions);
    if (choice === undefined || choice === "Cancel navigation")
      return { cancel: true };
  });

  pi.on("session_before_tree", async (_event, ctx) => {
    if (!ctx.hasUI) return;

    const confirmed = await ctx.ui.confirm(
      "Confirm tree rewind",
      "Apply the selected rewind option and continue navigation?"
    );
    if (!confirmed) return { cancel: true };
  });
}

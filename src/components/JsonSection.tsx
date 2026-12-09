import { CollapseAllIcon, ExpandAllIcon } from "./Icons";
import type { useJsonFold } from "./useJsonFold";

/** The fold button: one control that closes every block, then opens them again. */
export function FoldAllButton({
  fold,
  labeled,
}: {
  fold: ReturnType<typeof useJsonFold>;
  labeled?: boolean;
}) {
  if (!fold.canFold) return null;
  const label = fold.allFolded ? "Expand all" : "Collapse all";
  return (
    <button
      type="button"
      className={`btn btn--small btn--icon${labeled ? "" : " btn--square"}`}
      aria-label={label}
      title={label}
      onClick={fold.toggleAll}
    >
      {fold.allFolded ? <ExpandAllIcon /> : <CollapseAllIcon />}
      {labeled && label}
    </button>
  );
}

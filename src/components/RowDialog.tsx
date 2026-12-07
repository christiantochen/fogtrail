import { useEffect, useMemo, useRef, useState } from "react";
import type { ColumnInfo, ResultColumn } from "../api/types";
import { copyText } from "../lib/clipboard";
import { findRanges, MAX_HITS, stepHit, type Range } from "../lib/find";
import { findInRow, hitsLabel } from "../lib/rowFind";
import {
  isWide,
  KIND_FILTERS,
  rowObject,
  type KindFilter,
} from "../lib/rowGroups";
import {
  hasInexactNumber,
  rowTitle,
  splitRow,
  type JsonField,
} from "../lib/sql";
import { useUi } from "../state/ui";
import { FoldAllButton } from "./JsonSection";
import { JsonText } from "./JsonText";
import { ArrowLeftIcon } from "./Icons";
import { Marked } from "./Marked";
import { RowBody } from "./RowBody";
import { useEscape } from "./useEscape";
import type { FkLink } from "./useForeignKeys";
import { useJsonFold, useRevealHit } from "./useJsonFold";

const FOCUSABLE =
  "button:not(:disabled), [href], input, [tabindex]:not([tabindex='-1'])";

/**
 * A row in a big dialog over the table: every column in table order, or one JSON value on its
 * own (opened from the list, with a way back). It is for reading; the side panel is for looking
 * at rows one after another while the table stays in view.
 */
export function RowDialog({
  schema,
  table,
  info,
  columns,
  row,
  position,
  count,
  json,
  onMove,
  onJson,
  link,
  hiddenCount = 0,
  peek,
  onClose,
}: {
  schema: string;
  table: string;
  /** What the structure says about each column, by name; empty until it has loaded. */
  info: Map<string, ColumnInfo>;
  columns: ResultColumn[];
  row: (string | null)[];
  position: number;
  count: number;
  /** Index of the JSON column to show alone, or null for the whole row. */
  json: number | null;
  onMove: (delta: number) => void;
  /** Show one JSON value on its own, or null to go back to the whole row. */
  onJson: (column: number | null) => void;
  /** Where this row's value in a column leads, when the column is a foreign key. */
  link?: (column: string) => FkLink | null;
  /** Columns the Columns menu leaves out, which this dialog does not show. */
  hiddenCount?: number;
  /**
   * Set when this dialog shows the row a foreign key points at: it has its own heading, no
   * arrows between rows, a footer, and a way back to the key or row it was opened from.
   */
  peek?: {
    /** In place of the usual "schema.table · Row 1 of 1 · N columns". */
    label: string;
    footer: React.ReactNode;
    onBack?: () => void;
  };
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const opened = useRef<number | null>(null);
  const hideNull = useUi((s) => s.hideNull);
  const setHideNull = useUi((s) => s.setHideNull);
  // The same pins as the grid: up to three columns that stay in view.
  const pinned = useUi((s) => s.sqlPinned);
  const togglePinned = useUi((s) => s.togglePinnedColumn);
  const jsonView = useUi((s) => s.jsonView);
  const setJsonView = useUi((s) => s.setJsonView);
  const split = useMemo(() => splitRow(columns, row), [columns, row]);
  const solo =
    json === null ? undefined : split.json.find((f) => f.index === json);
  // A wide table gets groups and a kind filter; both are kept while moving between rows.
  const wide = isWide(columns.length);
  const [kind, setKind] = useState<KindFilter>("all");
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());

  // Find: kept while moving between rows and between the list and one value.
  const [term, setTerm] = useState("");
  const [at, setAt] = useState(0);
  const search = useRef<HTMLInputElement>(null);
  const hits = useMemo(
    () => findInRow(columns, row, split.json, term),
    [columns, row, split, term],
  );
  // One JSON value on its own is searched for every match inside it.
  const soloRanges = useMemo(
    () =>
      solo
        ? findRanges(jsonView === "raw" ? solo.raw : solo.pretty, term).slice(
            0,
            MAX_HITS,
          )
        : [],
    [solo, term, jsonView],
  );
  const total = solo ? soloRanges.length : hits.total;
  const current = Math.min(at, Math.max(total - 1, 0));
  // Keep the match the search is on in view.
  useEffect(() => {
    box.current
      ?.querySelector('[data-current="true"]')
      ?.scrollIntoView?.({ block: "center" });
  }, [term, current, position, total, solo]);

  const move = (delta: number) => {
    setAt(0);
    onMove(delta);
  };
  const open = (column: number) => {
    opened.current = column;
    setAt(0);
    onJson(column);
  };
  // Esc steps back: from one value to the row, then closes (see useEscape for focus outside).
  const escape = () => {
    if (solo) {
      setAt(0);
      onJson(null);
    } else onClose();
  };
  useEscape(escape);

  // Up and down move between rows, wherever focus is, except while typing in a text box.
  const keys = useRef({ solo: false, position, count, move });
  useEffect(() => {
    keys.current = { solo: solo !== undefined, position, count, move };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const t = e.target;
      if (
        t instanceof HTMLTextAreaElement ||
        t instanceof HTMLSelectElement ||
        (t instanceof HTMLInputElement &&
          !["checkbox", "radio", "button"].includes(t.type)) ||
        (t instanceof HTMLElement && t.isContentEditable)
      )
        return;
      const k = keys.current;
      if (k.solo) return;
      const delta = e.key === "ArrowUp" ? -1 : 1;
      e.preventDefault();
      if (k.position + delta >= 0 && k.position + delta < k.count)
        k.move(delta);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Focus moves in, and goes back to where it was when the dialog closes.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    close.current?.focus();
    return () => {
      if (before?.isConnected) before.focus();
    };
  }, []);
  // Opening one value puts focus on Back; going back puts it on that value's Open button.
  const soloAt = solo?.index;
  useEffect(() => {
    if (soloAt !== undefined) back.current?.focus();
    else if (opened.current !== null) {
      box.current
        ?.querySelector<HTMLElement>(`[data-open="${opened.current}"]`)
        ?.focus();
      opened.current = null;
    }
  }, [soloAt]);

  const label = `Row ${position + 1} of ${count}`;
  const title = rowTitle(table, columns, row);
  const searchBox = (
    <div className="find find--dialog">
      <input
        ref={search}
        type="search"
        className="find__input"
        aria-label={solo ? "Find in value" : "Find in row"}
        placeholder={solo ? "Find in value" : "Find a column or a value"}
        value={term}
        onChange={(e) => {
          setTerm(e.target.value);
          setAt(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && total > 0) {
            e.preventDefault();
            setAt(stepHit(current, total, e.shiftKey));
          } else if (e.key === "Escape" && term !== "") {
            // The first Esc clears the search; a second one steps back or closes.
            e.preventDefault();
            e.stopPropagation();
            setTerm("");
          }
        }}
      />
      {term !== "" && (
        <span className="find__count" role="status">
          {hitsLabel(total, current)}
        </span>
      )}
    </div>
  );
  const closeButton = (
    <button
      ref={close}
      type="button"
      className="btn btn--small"
      onClick={onClose}
    >
      Close <kbd className="rowdialog__kbd">Esc</kbd>
    </button>
  );

  return (
    <div
      className="scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={box}
        className={`rowdialog${wide || solo ? " rowdialog--tall" : ""}${peek ? " rowdialog--peek" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={solo ? columns[solo.index].name : "Row details"}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            escape();
          } else if (
            e.key === "/" &&
            !e.metaKey &&
            !e.ctrlKey &&
            !e.altKey &&
            !(
              e.target instanceof HTMLInputElement ||
              e.target instanceof HTMLTextAreaElement
            )
          ) {
            // The sidebar also listens for "/"; inside the dialog it belongs to the search.
            e.preventDefault();
            e.stopPropagation();
            search.current?.focus();
            search.current?.select();
          } else if (
            (e.metaKey || e.ctrlKey) &&
            !e.shiftKey &&
            e.key.toLowerCase() === "f"
          ) {
            e.preventDefault();
            search.current?.focus();
            search.current?.select();
          } else if (e.key === "Tab" && box.current) {
            // Tab stays inside the dialog.
            const items = [
              ...box.current.querySelectorAll<HTMLElement>(FOCUSABLE),
            ];
            const first = items[0];
            const last = items[items.length - 1];
            if (e.shiftKey && document.activeElement === first) {
              e.preventDefault();
              last?.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
              e.preventDefault();
              first?.focus();
            }
          }
        }}
      >
        {solo ? (
          <SoloJson
            field={solo}
            name={columns[solo.index].name}
            label={`${title} · ${label}`}
            backButton={
              <button
                ref={back}
                type="button"
                className="btn btn--small btn--icon"
                onClick={escape}
              >
                <ArrowLeftIcon /> Back to row
              </button>
            }
            closeButton={closeButton}
            searchBox={searchBox}
            ranges={soloRanges}
            current={term === "" ? -1 : current}
            view={jsonView}
            onView={(v) => {
              setAt(0);
              setJsonView(v);
            }}
          />
        ) : (
          <>
            <div className="rowdialog__head">
              {peek?.onBack && (
                <button
                  type="button"
                  className="btn btn--small btn--icon"
                  aria-label="Back"
                  title="Back"
                  onClick={peek.onBack}
                >
                  <ArrowLeftIcon />
                </button>
              )}
              <div className="rowpanel__title">
                <span
                  className="rowpanel__label"
                  title={peek ? peek.label : undefined}
                >
                  {peek
                    ? peek.label
                    : `${schema}.${table} · ${label} · ${columns.length} columns`}
                  {hiddenCount > 0 ? ` · ${hiddenCount} hidden` : ""}
                </span>
                <span className="rowpanel__name mono">{title}</span>
              </div>
              {!peek && (
                <>
                  <button
                    type="button"
                    className="btn btn--small"
                    aria-label="Previous row"
                    title="Previous row (↑)"
                    disabled={position === 0}
                    onClick={() => move(-1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="btn btn--small"
                    aria-label="Next row"
                    title="Next row (↓)"
                    disabled={position >= count - 1}
                    onClick={() => move(1)}
                  >
                    ↓
                  </button>
                </>
              )}
              <button
                type="button"
                className="btn btn--small"
                onClick={() =>
                  void copyText(
                    JSON.stringify(
                      rowObject(columns, row, split.json),
                      null,
                      2,
                    ),
                    "row as JSON",
                  )
                }
              >
                Copy row as JSON
              </button>
              {closeButton}
            </div>
            <div className="rowdialog__bar">
              {searchBox}
              {wide && (
                <div className="tabs" role="group" aria-label="Column kind">
                  {KIND_FILTERS.map((k) => (
                    <button
                      key={k.id}
                      type="button"
                      className="tab"
                      aria-pressed={kind === k.id}
                      onClick={() => setKind(k.id)}
                    >
                      {k.label}
                    </button>
                  ))}
                </div>
              )}
              <span className="rowdialog__spacer" />
              <label className="rowdialog__check">
                <input
                  type="checkbox"
                  checked={hideNull}
                  onChange={(e) => setHideNull(e.target.checked)}
                />
                Hide null
              </label>
            </div>
            <RowBody
              key={position}
              columns={columns}
              row={row}
              variant="dialog"
              onOpenJson={open}
              dialog={{
                find: { term, hits, current },
                hideNull,
                onHideNull: setHideNull,
                info,
                link,
                pinned,
                onPin: togglePinned,
                kind,
                grouped: wide,
                collapsed,
                onCollapsed: (next) => setCollapsed(next),
              }}
            />
            {peek && <div className="rowdialog__foot">{peek.footer}</div>}
          </>
        )}
      </div>
    </div>
  );
}

/** One JSON value on its own, with everything open to start with. */
function SoloJson({
  field,
  name,
  label,
  backButton,
  closeButton,
  searchBox,
  ranges,
  current,
  view,
  onView,
}: {
  field: JsonField;
  name: string;
  label: string;
  backButton: React.ReactNode;
  closeButton: React.ReactNode;
  searchBox: React.ReactNode;
  ranges: readonly Range[];
  current: number;
  view: "formatted" | "raw";
  onView: (view: "formatted" | "raw") => void;
}) {
  const fold = useJsonFold(field.pretty, false);
  const raw = view === "raw";
  const lines = (raw ? field.raw : field.pretty).split("\n").length;
  useRevealHit(fold, field.pretty, raw ? [] : ranges, current);
  // JSON.parse keeps only what a double can hold, so a big id would read differently here.
  const inexact =
    !raw && field.source === "json" && hasInexactNumber(field.raw);
  return (
    <>
      <div className="rowdialog__head">
        {backButton}
        <div className="rowpanel__title">
          <span className="rowpanel__label">{label}</span>
          <span className="rowdialog__solotitle">
            <span className="rowpanel__name mono">{name}</span>
            <span className="badge mono">
              {field.source === "json"
                ? "json"
                : field.source === "array"
                  ? "array"
                  : "text"}
            </span>
            {field.source === "text" && (
              <span className="badge mono">json detected</span>
            )}
          </span>
        </div>
        {closeButton}
      </div>
      <div className="rowdialog__bar">
        <div className="tabs" role="tablist" aria-label="Value view">
          {(["formatted", "raw"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              className="tab"
              aria-selected={view === v}
              onClick={() => onView(v)}
            >
              {v === "formatted" ? "Formatted" : "Raw"}
            </button>
          ))}
        </div>
        {searchBox}
        <span className="rowdialog__spacer" />
        {!raw && <FoldAllButton fold={fold} labeled />}
        <button
          type="button"
          className="btn btn--small"
          onClick={() => void copyText(raw ? field.raw : field.pretty, name)}
        >
          {raw ? "Copy raw" : "Copy JSON"}
        </button>
      </div>
      {inexact && (
        <p className="rowdialog__notice" role="status">
          A number in this value is too big to show exactly here. Open Raw to
          see it as stored.
        </p>
      )}
      <div className="rowdialog__solo">
        {raw ? (
          <pre className="code code--raw">
            <Marked text={field.raw} ranges={ranges} current={current} />
          </pre>
        ) : (
          <JsonText
            text={field.pretty}
            ranges={ranges}
            current={current}
            folding={fold.folding}
          />
        )}
      </div>
      <div className="rowdialog__foot">
        <span>
          {lines} {lines === 1 ? "line" : "lines"}
        </span>
      </div>
    </>
  );
}

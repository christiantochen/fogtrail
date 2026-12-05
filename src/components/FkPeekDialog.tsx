import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { rowsKey, useRows, useStructure } from "../api/queries";
import type { RowPage } from "../api/types";
import { canStepBack, currentTarget, stepBack, type Peek } from "../lib/fkPeek";
import { liveHidden, loadHidden, shownIndexes } from "../lib/hiddenColumns";
import { useUi } from "../state/ui";
import { ArrowLeftIcon } from "./Icons";
import { RowDialog } from "./RowDialog";
import { useEscape } from "./useEscape";
import { useForeignKeys, type FkLink } from "./useForeignKeys";

/**
 * The row a foreign key points at, in a dialog over the table: what a click on a key shows,
 * so nothing is left behind and Esc is all it takes to go back to reading. A key inside it
 * replaces what it shows, and the arrow in the header goes back a step.
 */
export function FkPeekDialog({
  peek,
  onPeek,
  onClose,
}: {
  peek: Peek;
  /** The trail after a step: more keys followed, one step back, or null to show the row dialog. */
  onPeek: (next: Peek | null) => void;
  onClose: () => void;
}) {
  const target = currentTarget(peek);
  // Focus goes back to what opened the first peek once everything closes. It is read while
  // rendering, because the dialogs inside move focus in their own effects, which run first.
  const [before] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(
    () => () => {
      if (before?.isConnected) before.focus();
    },
    [before],
  );
  return (
    <PeekRow
      key={`${peek.trail.length}|${target.schema}|${target.table}|${target.filter}`}
      peek={peek}
      onPeek={onPeek}
      onClose={onClose}
    />
  );
}

function PeekRow({
  peek,
  onPeek,
  onClose,
}: {
  peek: Peek;
  onPeek: (next: Peek | null) => void;
  onClose: () => void;
}) {
  const t = currentTarget(peek);
  const profileId = useUi((s) => s.connectedId) ?? "";
  const follow = useUi((s) => s.followForeignKey);
  const view = useMemo(() => ({ filter: t.filter }), [t.filter]);
  // One row is all that is shown; a second one only tells that the key matches several.
  const q = useRows(t.schema, t.table, 0, view, 1);
  const structure = useStructure(t.schema, t.table);
  const qc = useQueryClient();
  // This table's own Columns choice applies here too, as it does in its grid.
  const [hiddenRaw] = useState(() => loadHidden(profileId, t.schema, t.table));
  const full = q.data;
  const hidden = useMemo(
    () =>
      full
        ? liveHidden(
            hiddenRaw,
            full.columns.map((c) => c.name),
          )
        : [],
    [full, hiddenRaw],
  );
  const linkFor = useForeignKeys(t.schema, structure.data?.foreignKeys, hidden);
  const info = useMemo(
    () => new Map(structure.data?.columns.map((c) => [c.name, c])),
    [structure.data],
  );
  const shown = useMemo(
    () => (full ? project(full, hidden) : undefined),
    [full, hidden],
  );
  const [json, setJson] = useState<number | null>(null);

  const back = canStepBack(peek) ? () => onPeek(stepBack(peek)) : undefined;
  const open = () => {
    // The table takes over; the dialog has done its job.
    onClose();
    follow(t.schema, t.table, t.filter);
  };
  const openButton = (
    <button type="button" className="btn btn--small" onClick={open}>
      Open {t.table} filtered
    </button>
  );
  const heading = `${t.schema}.${t.table}`;

  if (full && shown && full.rows.length > 0) {
    const row = full.rows[0];
    return (
      <RowDialog
        schema={t.schema}
        table={t.table}
        info={info}
        columns={shown.columns}
        row={shown.rows[0]}
        position={0}
        count={1}
        json={json}
        onMove={() => {}}
        onJson={setJson}
        link={(column): FkLink | null => {
          const ref = linkFor(full.columns, row, column);
          return ref
            ? {
                label: ref.label,
                open: () =>
                  onPeek({
                    ...peek,
                    trail: [...peek.trail, ref.target],
                  }),
              }
            : null;
        }}
        hiddenCount={full.columns.length - shown.columns.length}
        peek={{
          label: heading,
          onBack: back,
          footer: (
            <>
              <span>
                Read-only · {full.hasMore ? "first of several rows" : "1 row"}
              </span>
              <span className="rowdialog__spacer" />
              {openButton}
            </>
          ),
        }}
        onClose={onClose}
      />
    );
  }

  // Not a row yet: reading, stopped, failed, or no such row.
  const reading = q.isFetching;
  const stopped = q.isPending && !q.isFetching && !q.isError;
  let body: React.ReactNode;
  if (reading) {
    body = (
      <div className="peekstate" aria-busy="true">
        <div className="skeleton" />
        <div className="skeleton" />
        <div className="skeleton" />
      </div>
    );
  } else if (q.isError) {
    body = (
      <div className="peekstate">
        <div role="alert" className="alert alert--block">
          <span>{q.error.message}</span>
        </div>
      </div>
    );
  } else if (stopped) {
    body = (
      <div className="peekstate">
        <div className="peekstate__title">Stopped.</div>
        <div className="peekstate__text">
          The read was cancelled before {t.table} answered.
        </div>
      </div>
    );
  } else {
    body = (
      <div className="peekstate">
        <div className="peekstate__title">No row found</div>
        <div className="peekstate__text">
          {t.table} has no row where <span className="mono">{t.filter}</span>.
          It may have been deleted, or this connection cannot see it.
        </div>
      </div>
    );
  }
  return (
    <PeekShell
      heading={heading}
      filter={t.filter}
      onBack={back}
      onClose={onClose}
      footer={
        reading ? (
          <>
            <span className="muted">Reading {t.table}…</span>
            <span className="rowdialog__spacer" />
            <button
              type="button"
              className="btn btn--small btn--attention"
              onClick={() =>
                void qc.cancelQueries({
                  queryKey: rowsKey(t.schema, t.table, 0, view, 1),
                })
              }
            >
              Cancel
            </button>
          </>
        ) : (
          <>
            <span className="rowdialog__spacer" />
            {(stopped || q.isError) && (
              <button
                type="button"
                className="btn btn--small"
                onClick={() => void q.refetch()}
              >
                Try again
              </button>
            )}
            {openButton}
          </>
        )
      }
    >
      {body}
    </PeekShell>
  );
}

/** The dialog around a peek that has no row to show yet. */
function PeekShell({
  heading,
  filter,
  onBack,
  onClose,
  footer,
  children,
}: {
  heading: string;
  /** The condition that found no row, shown the way a row's title is. */
  filter: string;
  onBack?: () => void;
  onClose: () => void;
  footer: React.ReactNode;
  children: React.ReactNode;
}) {
  useEscape(onClose);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => close.current?.focus(), []);
  return (
    <div
      className="scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="rowdialog rowdialog--peek"
        role="dialog"
        aria-modal="true"
        aria-label="Row details"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <div className="rowdialog__head">
          {onBack && (
            <button
              type="button"
              className="btn btn--small btn--icon"
              aria-label="Back"
              title="Back"
              onClick={onBack}
            >
              <ArrowLeftIcon />
            </button>
          )}
          <div className="rowpanel__title">
            <span className="rowpanel__label">{heading}</span>
            <span className="rowpanel__name mono">{filter}</span>
          </div>
          <button
            ref={close}
            type="button"
            className="btn btn--small"
            onClick={onClose}
          >
            Close <kbd className="rowdialog__kbd">Esc</kbd>
          </button>
        </div>
        {children}
        <div className="rowdialog__foot">{footer}</div>
      </div>
    </div>
  );
}

/** The page without the columns the person hid. */
function project(page: RowPage, hidden: readonly string[]): RowPage {
  const names = page.columns.map((c) => c.name);
  const keep = shownIndexes(names, hidden);
  if (keep.length === names.length) return page;
  return {
    ...page,
    columns: keep.map((i) => page.columns[i]),
    rows: page.rows.map((row) => keep.map((i) => row[i])),
  };
}

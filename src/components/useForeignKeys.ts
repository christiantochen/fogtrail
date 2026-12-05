import { useCallback } from "react";
import type { ForeignKeyInfo, ResultColumn } from "../api/types";
import { fkFilter, fkFor, fkLabel } from "../lib/fk";
import type { PeekTarget } from "../lib/fkPeek";
import { sqlDialectOf } from "../lib/sql";
import { useUi } from "../state/ui";

/** Where a foreign-key value leads. */
export interface FkRef {
  /** "customers.id", for the tooltip and the chip. */
  label: string;
  target: PeekTarget;
}

/** A foreign-key value as a cell or a chip shows it: where it leads, and what a click does. */
export interface FkLink {
  label: string;
  /** Peek at the row it points to, in a dialog. */
  open: () => void;
}

/**
 * Finds where one value of a row leads, or null when its column is no foreign key, the key
 * has a null part, or the structure has not loaded yet.
 */
export function useForeignKeys(
  schema: string,
  foreignKeys: readonly ForeignKeyInfo[] | undefined,
  /** Columns the person hid: a key with one of them has no link, so its value stays off screen. */
  hidden: readonly string[] = [],
): (
  columns: readonly ResultColumn[],
  row: readonly (string | null)[],
  column: string,
) => FkRef | null {
  const dialect = sqlDialectOf(useUi((s) => s.connected?.driver));
  return useCallback(
    (columns, row, column) => {
      if (!foreignKeys || foreignKeys.length === 0) return null;
      const fk = fkFor(foreignKeys, column);
      if (!fk || fk.columns.some((c) => hidden.includes(c))) return null;
      const filter = fkFilter(dialect, fk, columns, row);
      if (filter === null) return null;
      const label = fkLabel(fk, schema);
      return {
        label,
        target: { schema: fk.refSchema, table: fk.refTable, filter, label },
      };
    },
    [dialect, foreignKeys, hidden, schema],
  );
}

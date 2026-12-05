/** One row a foreign key points at: the table, and the WHERE condition that finds it. */
export interface PeekTarget {
  schema: string;
  table: string;
  filter: string;
  /** "customers.id", for the tooltip and the chip. */
  label: string;
}

/**
 * The foreign keys followed inside the peek dialog, newest last. `fromDialog` is set when the
 * first one was opened from the row dialog, which the arrow then goes back to.
 */
export interface Peek {
  trail: readonly PeekTarget[];
  fromDialog: boolean;
}

/** Opens a peek, or follows a key inside the one that is open. */
export function openPeek(
  peek: Peek | null,
  target: PeekTarget,
  fromDialog: boolean,
): Peek {
  return peek
    ? { ...peek, trail: [...peek.trail, target] }
    : { trail: [target], fromDialog };
}

/** Whether there is a step back: an earlier peek, or the row dialog it was opened from. */
export function canStepBack(peek: Peek): boolean {
  return peek.trail.length > 1 || peek.fromDialog;
}

/**
 * One step back. Null once the trail is used up, when the row dialog it came from is shown
 * again. With nothing to go back to, the peek stays as it is.
 */
export function stepBack(peek: Peek): Peek | null {
  if (peek.trail.length > 1) return { ...peek, trail: peek.trail.slice(0, -1) };
  return peek.fromDialog ? null : peek;
}

/** The row the peek shows now. */
export const currentTarget = (peek: Peek): PeekTarget =>
  peek.trail[peek.trail.length - 1];

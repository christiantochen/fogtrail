import { describe, expect, it } from "vitest";
import {
  canStepBack,
  currentTarget,
  openPeek,
  stepBack,
  type PeekTarget,
} from "./fkPeek";

const t = (id: number): PeekTarget => ({
  schema: "shop",
  table: "customers",
  filter: `\`id\` = ${id}`,
  label: "customers.id",
});

describe("openPeek", () => {
  it("starts a trail of one", () => {
    const p = openPeek(null, t(48), false);
    expect(p.trail).toEqual([t(48)]);
    expect(p.fromDialog).toBe(false);
    expect(currentTarget(p)).toEqual(t(48));
  });
  it("adds to the trail and keeps where it started", () => {
    const p = openPeek(openPeek(null, t(48), true), t(31), false);
    expect(p.trail).toEqual([t(48), t(31)]);
    expect(p.fromDialog).toBe(true);
    expect(currentTarget(p)).toEqual(t(31));
  });
  it("does not change the peek it was given", () => {
    const first = openPeek(null, t(48), false);
    openPeek(first, t(31), false);
    expect(first.trail).toEqual([t(48)]);
  });
});

describe("openPeek, once it is open", () => {
  it("keeps where it was opened from, whatever the later keys say", () => {
    const p = openPeek(openPeek(null, t(48), false), t(31), true);
    expect(p.fromDialog).toBe(false);
  });
});

describe("stepBack", () => {
  it("does not change the peek it was given", () => {
    const p = openPeek(openPeek(null, t(48), true), t(31), false);
    stepBack(p);
    expect(p.trail).toEqual([t(48), t(31)]);
  });
  it("walks a trail of three back to its first key", () => {
    let p = openPeek(
      openPeek(openPeek(null, t(1), false), t(2), false),
      t(3),
      false,
    );
    p = stepBack(p)!;
    expect(currentTarget(p)).toEqual(t(2));
    p = stepBack(p)!;
    expect(currentTarget(p)).toEqual(t(1));
    expect(canStepBack(p)).toBe(false);
  });
  it("goes back one key at a time", () => {
    const p = openPeek(openPeek(null, t(48), false), t(31), false);
    expect(canStepBack(p)).toBe(true);
    const back = stepBack(p);
    expect(back?.trail).toEqual([t(48)]);
  });
  it("has nowhere to go from the first key of a table click", () => {
    const p = openPeek(null, t(48), false);
    expect(canStepBack(p)).toBe(false);
    expect(stepBack(p)).toBe(p);
  });
  it("returns to the row dialog from the first key opened there", () => {
    const p = openPeek(null, t(48), true);
    expect(canStepBack(p)).toBe(true);
    expect(stepBack(p)).toBeNull();
  });
  it("walks a chain started in the row dialog back to it", () => {
    let p = openPeek(openPeek(null, t(48), true), t(31), false);
    p = stepBack(p)!;
    expect(currentTarget(p)).toEqual(t(48));
    expect(stepBack(p)).toBeNull();
  });
});

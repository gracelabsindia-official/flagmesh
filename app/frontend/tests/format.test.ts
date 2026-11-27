import { describe, expect, it } from "vitest";

import { absTime, formatState, relTime } from "@/lib/format";

describe("format", () => {
  it("treats offset-less timestamps as UTC", () => {
    expect(absTime("2026-11-19T10:00:00")).toBe(absTime("2026-11-19T10:00:00Z"));
  });
  it("formats relative time", () => {
    const now = Date.parse("2026-11-19T10:00:00Z");
    expect(relTime("2026-11-19T09:58:00Z", now)).toBe("2m ago");
    expect(relTime(null)).toBe("never");
  });
  it("describes feature states", () => {
    expect(formatState({ enabled: false })).toBe("off");
    expect(formatState({ enabled: true, value: "secondary" })).toBe("on · secondary");
    expect(formatState(null)).toBe("-");
  });
});

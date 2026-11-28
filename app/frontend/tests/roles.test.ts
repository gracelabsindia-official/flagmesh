import { describe, expect, it } from "vitest";

import { homeViews, joinWords, ROLES, rolesWith } from "@/features/governance/roles";

describe("roles", () => {
  it("mirrors the backend permission table (app/backend/app/security/rbac.py)", () => {
    const table = Object.fromEntries(ROLES.map((r) => [r.id, [...r.perms].sort()]));
    expect(table).toEqual({
      admin: ["action.approve", "action.propose", "alert.channel", "budget.decide", "cost.write", "incident.declare", "incident.manage", "read", "registry.write", "report.share", "workspace.admin"],
      commander: ["action.approve", "action.propose", "alert.channel", "incident.declare", "incident.manage", "read", "report.share"],
      engineer: ["action.propose", "cost.write", "incident.declare", "read", "registry.write"],
      leadership: ["alert.channel", "budget.decide", "cost.write", "read", "report.share"],
    });
  });

  it("gives each role its own Command center views", () => {
    expect(homeViews("admin")).toEqual(["leadership", "oncall"]);
    expect(homeViews("commander")).toEqual(["oncall"]);
    expect(homeViews("engineer")).toEqual(["oncall"]);
    expect(homeViews("leadership")).toEqual(["leadership"]);
  });

  it("names who can approve in plain words", () => {
    expect(rolesWith("action.approve").map((r) => r.plural)).toEqual(["Admins", "Incident commanders"]);
    expect(rolesWith("cost.write").map((r) => r.id)).toEqual(["admin", "engineer", "leadership"]);
    expect(rolesWith("budget.decide").map((r) => r.id)).toEqual(["admin", "leadership"]);
    expect(joinWords(["A"])).toBe("A");
    expect(joinWords(["A", "B", "C"])).toBe("A, B and C");
  });
});

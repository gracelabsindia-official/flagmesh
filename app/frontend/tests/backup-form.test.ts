import { describe, expect, it } from "vitest";

import { backupProblem, emptyBackup, toBackupInput } from "@/features/registry/BackupFields";
import { slug } from "@/features/registry/NewFeatureDialog";
import type { Resource } from "@/types/api";

const svc = { id: "r1", key: "fireworks-ai", name: "Fireworks AI" } as Resource;
const ok = { ...emptyBackup("fireworks-ai"), env: "env-key", envName: "Production", behavior: "Summaries use the backup provider" };

describe("slug", () => {
  it("turns a name into a valid registry key", () => {
    expect(slug("AI Summaries (beta)!")).toBe("ai_summaries_beta");
    expect(slug("  Stripe Payments ", "-")).toBe("stripe-payments");
    expect(slug("***")).toBe("");
  });
});

describe("backup form", () => {
  it("asks for an environment, a value for set_value, and a real description", () => {
    expect(backupProblem({ ...ok, env: " " })).toMatch(/environment/);
    expect(backupProblem({ ...ok, action: "set_value", value: "" })).toMatch(/value/);
    expect(backupProblem({ ...ok, behavior: "short" })).toMatch(/users see/);
    expect(backupProblem(ok)).toBeNull();
  });

  it("builds the API body with a readable name and typed values", () => {
    const off = toBackupInput(ok, [svc]);
    expect(off).toMatchObject({ name: "Turn off when Fireworks AI fails", action_type: "disable", target_value: null, mitigates_resource_key: "fireworks-ai" });
    const set = toBackupInput({ ...ok, action: "set_value", value: "openai" }, [svc]);
    expect(set.target_value).toBe("openai");
    expect(toBackupInput({ ...ok, action: "set_value", value: "42" }, [svc]).target_value).toBe(42);
    expect(toBackupInput({ ...ok, action: "set_value", value: '{"a":1}' }, [svc]).target_value).toEqual({ a: 1 });
    expect(toBackupInput({ ...ok, service: "" }, [svc]).mitigates_resource_key).toBeNull();
  });
});

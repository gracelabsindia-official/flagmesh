import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { HealthBadge } from "@/components/ui/badges";

describe("HealthBadge", () => {
  it("renders missing health as unknown, never healthy", () => {
    render(<HealthBadge health={null} />);
    expect(screen.getByText("unknown")).toBeInTheDocument();
    expect(screen.queryByText("healthy")).toBeNull();
  });

  it("always shows the status word, not colour alone", () => {
    render(<HealthBadge health="compromised" />);
    expect(screen.getByText("compromised")).toBeInTheDocument();
  });
});

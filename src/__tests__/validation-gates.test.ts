import { describe, expect, it, beforeEach } from "vitest";
import { ValidationGates } from "../validation-gates.js";
import type { EnrichedProspect } from "../types.js";

function makeProspect(
  overrides: Partial<EnrichedProspect> = {}
): EnrichedProspect {
  return {
    company_name: "Acme Manufacturing",
    company_domain: "acme-manufacturing.com",
    contact_name: "Sarah Chen",
    contact_email: "s.chen@acme-manufacturing.com",
    contact_title: "VP of Operations",
    industry: "Manufacturing",
    enriched_at: new Date().toISOString(),
    enrichment: {
      company: {
        revenue_range: "$50M-$100M",
        employee_count: 340,
        industry_code: "NAICS-332710",
        headquarters: "Detroit, MI",
      },
      contact: {
        full_name: "Sarah Chen",
        title: "VP of Operations",
        linkedin_url: "https://linkedin.com/in/sarah-chen",
      },
      government: {
        osha_violations: 3,
      },
    },
    ...overrides,
  };
}

describe("ValidationGates", () => {
  let gates: ValidationGates;

  beforeEach(() => {
    gates = new ValidationGates();
  });

  describe("Gate 1: Required Fields", () => {
    it("passes when company_name and contact_email are present", () => {
      const result = gates.validate(makeProspect());
      const gate = result.gates.find((g) => g.gate === "required_fields");
      expect(gate?.passed).toBe(true);
    });

    it("fails when company_name is missing", () => {
      const result = gates.validate(makeProspect({ company_name: "" }));
      const gate = result.gates.find((g) => g.gate === "required_fields");
      expect(gate?.passed).toBe(false);
      expect(gate?.reason).toContain("company_name");
    });

    it("fails when contact_email is missing", () => {
      const result = gates.validate(makeProspect({ contact_email: "" }));
      const gate = result.gates.find((g) => g.gate === "required_fields");
      expect(gate?.passed).toBe(false);
      expect(gate?.reason).toContain("contact_email");
    });

    it("fails when both are missing", () => {
      const result = gates.validate(
        makeProspect({ company_name: "", contact_email: "" })
      );
      const gate = result.gates.find((g) => g.gate === "required_fields");
      expect(gate?.passed).toBe(false);
      expect(gate?.reason).toContain("company_name");
      expect(gate?.reason).toContain("contact_email");
    });
  });

  describe("Gate 2: Email Format", () => {
    it("passes with a valid email", () => {
      const result = gates.validate(makeProspect());
      const gate = result.gates.find((g) => g.gate === "email_format");
      expect(gate?.passed).toBe(true);
    });

    it("fails with an invalid email", () => {
      const result = gates.validate(
        makeProspect({ contact_email: "not-an-email" })
      );
      const gate = result.gates.find((g) => g.gate === "email_format");
      expect(gate?.passed).toBe(false);
    });

    it("fails with email missing @ symbol", () => {
      const result = gates.validate(
        makeProspect({ contact_email: "user.domain.com" })
      );
      const gate = result.gates.find((g) => g.gate === "email_format");
      expect(gate?.passed).toBe(false);
    });

    it("passes when email is absent (required_fields catches that)", () => {
      const result = gates.validate(
        makeProspect({ contact_email: undefined })
      );
      const gate = result.gates.find((g) => g.gate === "email_format");
      expect(gate?.passed).toBe(true);
    });
  });

  describe("Gate 3: Data Freshness", () => {
    it("passes when data is fresh", () => {
      const result = gates.validate(makeProspect());
      const gate = result.gates.find((g) => g.gate === "data_freshness");
      expect(gate?.passed).toBe(true);
    });

    it("fails when data is stale", () => {
      const staleDate = new Date();
      staleDate.setDate(staleDate.getDate() - 60);

      const result = gates.validate(
        makeProspect({ enriched_at: staleDate.toISOString() })
      );
      const gate = result.gates.find((g) => g.gate === "data_freshness");
      expect(gate?.passed).toBe(false);
      expect(gate?.reason).toContain("days old");
    });

    it("respects custom freshness threshold", () => {
      const customGates = new ValidationGates({ freshness_days: 7 });
      const tenDaysAgo = new Date();
      tenDaysAgo.setDate(tenDaysAgo.getDate() - 10);

      const result = customGates.validate(
        makeProspect({ enriched_at: tenDaysAgo.toISOString() })
      );
      const gate = result.gates.find((g) => g.gate === "data_freshness");
      expect(gate?.passed).toBe(false);
    });
  });

  describe("Gate 4: Duplicate Detection", () => {
    it("passes for the first occurrence", () => {
      const result = gates.validate(makeProspect());
      const gate = result.gates.find((g) => g.gate === "duplicate_detection");
      expect(gate?.passed).toBe(true);
    });

    it("fails when same email is seen twice", () => {
      gates.validate(makeProspect());
      const result = gates.validate(
        makeProspect({ company_name: "Different Company" })
      );
      const gate = result.gates.find((g) => g.gate === "duplicate_detection");
      expect(gate?.passed).toBe(false);
      expect(gate?.reason).toContain("Duplicate email");
    });

    it("fails when same domain is seen twice", () => {
      gates.validate(makeProspect());
      const result = gates.validate(
        makeProspect({
          contact_email: "different@acme-manufacturing.com",
        })
      );
      const gate = result.gates.find((g) => g.gate === "duplicate_detection");
      expect(gate?.passed).toBe(false);
      expect(gate?.reason).toContain("Duplicate domain");
    });

    it("resets tracking between runs", () => {
      gates.validate(makeProspect());
      gates.resetDuplicateTracking();
      const result = gates.validate(makeProspect());
      const gate = result.gates.find((g) => g.gate === "duplicate_detection");
      expect(gate?.passed).toBe(true);
    });
  });

  describe("Gate 5: Enrichment Completeness", () => {
    it("gives a high score for a fully enriched prospect", () => {
      const result = gates.validate(makeProspect());
      expect(result.score).toBeGreaterThan(70);
    });

    it("gives a low score for a barely enriched prospect", () => {
      const result = gates.validate(
        makeProspect({
          enrichment: {},
          contact_name: undefined,
          contact_email: undefined,
          contact_title: undefined,
          industry: undefined,
          company_domain: undefined,
        })
      );
      expect(result.score).toBeLessThan(30);
    });

    it("fails the gate when score is below 30", () => {
      const result = gates.validate(
        makeProspect({
          enrichment: {},
          contact_name: undefined,
          contact_email: undefined,
          contact_title: undefined,
          industry: undefined,
          company_domain: undefined,
        })
      );
      const gate = result.gates.find(
        (g) => g.gate === "enrichment_completeness"
      );
      expect(gate?.passed).toBe(false);
    });
  });

  describe("Overall validation", () => {
    it("passes when all gates pass", () => {
      const result = gates.validate(makeProspect());
      expect(result.passed).toBe(true);
      expect(result.failed_gates).toHaveLength(0);
    });

    it("fails when any gate fails", () => {
      const result = gates.validate(makeProspect({ contact_email: "" }));
      expect(result.passed).toBe(false);
      expect(result.failed_gates.length).toBeGreaterThan(0);
    });

    it("getFailedGates returns the same as validate().failed_gates", () => {
      const prospect = makeProspect({ contact_email: "bad" });
      // Need separate gates instances because duplicate tracking is stateful
      const gates1 = new ValidationGates();
      const gates2 = new ValidationGates();

      const fromValidate = gates1.validate(prospect).failed_gates;
      const fromMethod = gates2.getFailedGates(prospect);
      expect(fromMethod).toEqual(fromValidate);
    });
  });
});

import { describe, expect, it } from "vitest";
import { ClayPusher } from "../clay-pusher.js";
import type { ClayPayload, EnrichedProspect } from "../types.js";

function makeEnrichedProspect(
  overrides: Partial<EnrichedProspect> = {}
): EnrichedProspect {
  return {
    company_name: "Acme Manufacturing",
    company_domain: "acme-manufacturing.com",
    contact_name: "Sarah Chen",
    contact_email: "s.chen@acme-manufacturing.com",
    contact_title: "VP of Operations",
    industry: "Manufacturing",
    source: "clay-crm-pipeline",
    enriched_at: new Date().toISOString(),
    enrichment: {
      company: {
        revenue_range: "$50M-$100M",
        employee_count: 340,
      },
    },
    ...overrides,
  };
}

describe("ClayPusher", () => {
  describe("validatePayload", () => {
    it("returns no errors for a valid payload", () => {
      const pusher = new ClayPusher({
        webhook_url: "https://hooks.clay.com/test",
        dry_run: true,
      });

      const payload: ClayPayload = {
        company: { name: "Acme", domain: "acme.com" },
        contact: { email: "a@acme.com", name: "Test" },
        enrichment: {},
        metadata: {
          source: "pipeline",
          enriched_at: new Date().toISOString(),
          pipeline_version: "1.0.0",
          completeness_score: 80,
        },
      };

      expect(pusher.validatePayload(payload)).toEqual([]);
    });

    it("catches missing company name", () => {
      const pusher = new ClayPusher({
        webhook_url: "https://hooks.clay.com/test",
        dry_run: true,
      });

      const payload: ClayPayload = {
        company: { name: "" },
        contact: { email: "a@b.com" },
        enrichment: {},
        metadata: {
          source: "pipeline",
          enriched_at: new Date().toISOString(),
          pipeline_version: "1.0.0",
          completeness_score: 0,
        },
      };

      const errors = pusher.validatePayload(payload);
      expect(errors).toContain("company.name is required");
    });

    it("catches missing contact email", () => {
      const pusher = new ClayPusher({
        webhook_url: "https://hooks.clay.com/test",
        dry_run: true,
      });

      const payload: ClayPayload = {
        company: { name: "Acme" },
        contact: { email: "" },
        enrichment: {},
        metadata: {
          source: "pipeline",
          enriched_at: new Date().toISOString(),
          pipeline_version: "1.0.0",
          completeness_score: 0,
        },
      };

      const errors = pusher.validatePayload(payload);
      expect(errors).toContain("contact.email is required");
    });

    it("catches invalid email format", () => {
      const pusher = new ClayPusher({
        webhook_url: "https://hooks.clay.com/test",
        dry_run: true,
      });

      const payload: ClayPayload = {
        company: { name: "Acme" },
        contact: { email: "not-an-email" },
        enrichment: {},
        metadata: {
          source: "pipeline",
          enriched_at: new Date().toISOString(),
          pipeline_version: "1.0.0",
          completeness_score: 0,
        },
      };

      const errors = pusher.validatePayload(payload);
      expect(errors.some((e) => e.includes("format invalid"))).toBe(true);
    });

    it("catches missing metadata fields", () => {
      const pusher = new ClayPusher({
        webhook_url: "https://hooks.clay.com/test",
        dry_run: true,
      });

      const payload: ClayPayload = {
        company: { name: "Acme" },
        contact: { email: "a@b.com" },
        enrichment: {},
        metadata: {
          source: "",
          enriched_at: "",
          pipeline_version: "1.0.0",
          completeness_score: 0,
        },
      };

      const errors = pusher.validatePayload(payload);
      expect(errors).toContain("metadata.enriched_at is required");
      expect(errors).toContain("metadata.source is required");
    });
  });

  describe("push (dry run)", () => {
    it("succeeds in dry run mode with valid prospect", async () => {
      const pusher = new ClayPusher({
        webhook_url: "https://hooks.clay.com/test",
        dry_run: true,
      });

      const result = await pusher.push(makeEnrichedProspect(), 85);

      expect(result.success).toBe(true);
      expect(result.status_code).toBe(200);
      expect(result.retries_used).toBe(0);
    });

    it("fails in dry run mode when payload is invalid", async () => {
      const pusher = new ClayPusher({
        webhook_url: "https://hooks.clay.com/test",
        dry_run: true,
      });

      const result = await pusher.push(
        makeEnrichedProspect({ company_name: "", contact_email: "" }),
        0
      );

      expect(result.success).toBe(false);
      expect(result.error).toContain("Validation failed");
    });
  });

  describe("pushBatch (dry run)", () => {
    it("processes multiple prospects in order", async () => {
      const pusher = new ClayPusher({
        webhook_url: "https://hooks.clay.com/test",
        dry_run: true,
        batch_delay_ms: 10, // Fast for tests
      });

      const prospects = [
        {
          prospect: makeEnrichedProspect({
            contact_email: "a@acme.com",
          }),
          score: 80,
        },
        {
          prospect: makeEnrichedProspect({
            contact_email: "b@acme.com",
          }),
          score: 75,
        },
        {
          prospect: makeEnrichedProspect({
            contact_email: "c@acme.com",
          }),
          score: 90,
        },
      ];

      const results = await pusher.pushBatch(prospects);

      expect(results).toHaveLength(3);
      expect(results.every((r) => r.success)).toBe(true);
    });

    it("returns individual failures without stopping the batch", async () => {
      const pusher = new ClayPusher({
        webhook_url: "https://hooks.clay.com/test",
        dry_run: true,
        batch_delay_ms: 10,
      });

      const prospects = [
        { prospect: makeEnrichedProspect(), score: 80 },
        {
          prospect: makeEnrichedProspect({
            company_name: "",
            contact_email: "",
          }),
          score: 0,
        },
        { prospect: makeEnrichedProspect({ contact_email: "d@e.com" }), score: 70 },
      ];

      const results = await pusher.pushBatch(prospects);

      expect(results[0].success).toBe(true);
      expect(results[1].success).toBe(false);
      expect(results[2].success).toBe(true);
    });
  });
});

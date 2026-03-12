import { describe, expect, it } from "vitest";
import { EnrichmentPipeline, EnrichmentError } from "../enrichment-pipeline.js";
import type { EnrichmentData, Prospect } from "../types.js";

const SAMPLE_PROSPECT: Prospect = {
  company_name: "Acme Manufacturing",
  company_domain: "acme-manufacturing.com",
  contact_name: "Sarah Chen",
};

describe("EnrichmentPipeline", () => {
  describe("waterfall pattern", () => {
    it("runs steps in order and merges results", async () => {
      const pipeline = new EnrichmentPipeline();

      pipeline.addStep({
        name: "company-data",
        source: "mock-company",
        required: false,
        fn: async () => ({
          company: { revenue_range: "$50M-$100M", employee_count: 340 },
        }),
      });

      pipeline.addStep({
        name: "contact-data",
        source: "mock-contact",
        required: false,
        fn: async () => ({
          contact: { email: "s.chen@acme.com", title: "VP of Ops" },
        }),
      });

      const result = await pipeline.run(SAMPLE_PROSPECT);

      expect(result.data.company?.revenue_range).toBe("$50M-$100M");
      expect(result.data.contact?.email).toBe("s.chen@acme.com");
      expect(result.steps_succeeded).toContain("company-data");
      expect(result.steps_succeeded).toContain("contact-data");
    });

    it("continues when an optional step fails", async () => {
      const pipeline = new EnrichmentPipeline();

      pipeline.addStep({
        name: "failing-step",
        source: "mock",
        required: false,
        fn: async () => {
          throw new Error("API down");
        },
      });

      pipeline.addStep({
        name: "working-step",
        source: "mock",
        required: false,
        fn: async () => ({
          company: { employee_count: 100 },
        }),
      });

      const result = await pipeline.run(SAMPLE_PROSPECT);

      expect(result.steps_failed).toContain("failing-step");
      expect(result.steps_succeeded).toContain("working-step");
      expect(result.data.company?.employee_count).toBe(100);
    });

    it("throws when a required step fails", async () => {
      const pipeline = new EnrichmentPipeline();

      pipeline.addStep({
        name: "critical-step",
        source: "mock",
        required: true,
        fn: async () => {
          throw new Error("Critical failure");
        },
      });

      await expect(pipeline.run(SAMPLE_PROSPECT)).rejects.toThrow(
        EnrichmentError
      );
    });

    it("records steps that return empty results as failed", async () => {
      const pipeline = new EnrichmentPipeline();

      pipeline.addStep({
        name: "empty-step",
        source: "mock",
        required: false,
        fn: async () => ({}),
      });

      const result = await pipeline.run(SAMPLE_PROSPECT);
      expect(result.steps_failed).toContain("empty-step");
      expect(result.steps_succeeded).not.toContain("empty-step");
    });
  });

  describe("parallel pattern", () => {
    it("runs parallel steps concurrently and merges results", async () => {
      const pipeline = new EnrichmentPipeline();
      const callOrder: string[] = [];

      pipeline.addStep({
        name: "source-a",
        source: "mock-a",
        required: false,
        pattern: "parallel",
        fn: async () => {
          callOrder.push("a-start");
          await delay(50);
          callOrder.push("a-end");
          return { company: { revenue_range: "$10M" } };
        },
      });

      pipeline.addStep({
        name: "source-b",
        source: "mock-b",
        required: false,
        pattern: "parallel",
        fn: async () => {
          callOrder.push("b-start");
          await delay(10);
          callOrder.push("b-end");
          return { contact: { email: "test@test.com" } };
        },
      });

      const result = await pipeline.run(SAMPLE_PROSPECT);

      // Both should have started before either finished (parallel)
      expect(callOrder[0]).toBe("a-start");
      expect(callOrder[1]).toBe("b-start");

      // Both results merged
      expect(result.data.company?.revenue_range).toBe("$10M");
      expect(result.data.contact?.email).toBe("test@test.com");
    });

    it("continues when an optional parallel step fails", async () => {
      const pipeline = new EnrichmentPipeline();

      pipeline.addStep({
        name: "good-parallel",
        source: "mock",
        required: false,
        pattern: "parallel",
        fn: async () => ({ company: { employee_count: 50 } }),
      });

      pipeline.addStep({
        name: "bad-parallel",
        source: "mock",
        required: false,
        pattern: "parallel",
        fn: async () => {
          throw new Error("Timeout");
        },
      });

      const result = await pipeline.run(SAMPLE_PROSPECT);
      expect(result.steps_succeeded).toContain("good-parallel");
      expect(result.steps_failed).toContain("bad-parallel");
    });
  });

  describe("mixed waterfall + parallel", () => {
    it("runs waterfall first, then parallel", async () => {
      const pipeline = new EnrichmentPipeline();
      const order: string[] = [];

      pipeline.addStep({
        name: "waterfall-1",
        source: "mock",
        required: false,
        fn: async () => {
          order.push("waterfall");
          return { company: { revenue_range: "$1M" } };
        },
      });

      pipeline.addStep({
        name: "parallel-1",
        source: "mock",
        required: false,
        pattern: "parallel",
        fn: async () => {
          order.push("parallel");
          return { contact: { email: "a@b.com" } };
        },
      });

      await pipeline.run(SAMPLE_PROSPECT);

      expect(order[0]).toBe("waterfall");
      expect(order[1]).toBe("parallel");
    });
  });

  describe("deep merge behavior", () => {
    it("merges nested objects without overwriting existing data", async () => {
      const pipeline = new EnrichmentPipeline();

      pipeline.addStep({
        name: "step-1",
        source: "mock",
        required: false,
        fn: async () => ({
          company: { revenue_range: "$50M", employee_count: 200 },
        }),
      });

      pipeline.addStep({
        name: "step-2",
        source: "mock",
        required: false,
        fn: async () => ({
          company: { headquarters: "NYC" },
        }),
      });

      const result = await pipeline.run(SAMPLE_PROSPECT);

      // step-2 should fill in headquarters without wiping revenue/employee
      expect(result.data.company?.revenue_range).toBe("$50M");
      expect(result.data.company?.employee_count).toBe(200);
      expect(result.data.company?.headquarters).toBe("NYC");
    });
  });

  describe("getStepCount", () => {
    it("returns correct counts", () => {
      const pipeline = new EnrichmentPipeline();

      pipeline.addStep({
        name: "w1",
        source: "m",
        required: false,
        fn: async () => ({}),
      });
      pipeline.addStep({
        name: "p1",
        source: "m",
        required: false,
        pattern: "parallel",
        fn: async () => ({}),
      });
      pipeline.addStep({
        name: "p2",
        source: "m",
        required: false,
        pattern: "parallel",
        fn: async () => ({}),
      });

      expect(pipeline.getStepCount()).toEqual({
        waterfall: 1,
        parallel: 2,
        total: 3,
      });
    });
  });

  describe("duration tracking", () => {
    it("records execution duration in milliseconds", async () => {
      const pipeline = new EnrichmentPipeline();

      pipeline.addStep({
        name: "slow-step",
        source: "mock",
        required: false,
        fn: async () => {
          await delay(50);
          return { company: { employee_count: 1 } };
        },
      });

      const result = await pipeline.run(SAMPLE_PROSPECT);
      expect(result.duration_ms).toBeGreaterThanOrEqual(40);
    });
  });
});

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

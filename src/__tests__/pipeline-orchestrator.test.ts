import { describe, expect, it } from "vitest";
import { EnrichmentPipeline } from "../enrichment-pipeline.js";
import { PipelineOrchestrator } from "../pipeline-orchestrator.js";
import type { Prospect } from "../types.js";

const SAMPLE_PROSPECTS: Prospect[] = [
  {
    company_name: "Acme Manufacturing",
    company_domain: "acme-manufacturing.com",
    contact_email: "s.chen@acme-manufacturing.com",
    contact_name: "Sarah Chen",
    contact_title: "VP of Operations",
    industry: "Manufacturing",
  },
  {
    company_name: "Midwest Pharma",
    company_domain: "midwest-pharma.com",
    contact_email: "jwright@midwest-pharma.com",
    contact_name: "Dr. James Wright",
    contact_title: "Chief Compliance Officer",
    industry: "Pharmaceutical",
  },
  {
    company_name: "Sunrise Healthcare",
    company_domain: "sunrise-healthcare.com",
    contact_email: "lpatel@sunrise-healthcare.com",
    contact_name: "Lisa Patel",
    contact_title: "Practice Manager",
    industry: "Healthcare",
  },
];

function buildEnrichmentPipeline(): EnrichmentPipeline {
  const pipeline = new EnrichmentPipeline();

  pipeline.addStep({
    name: "company-enrichment",
    source: "mock-company",
    required: false,
    fn: async (prospect) => ({
      company: {
        revenue_range: "$50M-$100M",
        employee_count: 340,
        industry_code: "NAICS-332710",
        headquarters: "Detroit, MI",
      },
    }),
  });

  pipeline.addStep({
    name: "contact-enrichment",
    source: "mock-contact",
    required: false,
    fn: async (prospect) => ({
      contact: {
        full_name: prospect.contact_name ?? "Unknown",
        title: prospect.contact_title,
        email: prospect.contact_email,
        linkedin_url: "https://linkedin.com/in/test",
      },
    }),
  });

  pipeline.addStep({
    name: "government-data",
    source: "mock-government",
    required: false,
    pattern: "parallel",
    fn: async () => ({
      government: {
        osha_violations: 2,
        osha_last_inspection: "2025-09-14",
      },
    }),
  });

  return pipeline;
}

describe("PipelineOrchestrator", () => {
  describe("loadProspectsFromArray", () => {
    it("loads prospects from an array", () => {
      const pipeline = buildEnrichmentPipeline();
      const orchestrator = new PipelineOrchestrator(pipeline);

      const loaded = orchestrator.loadProspectsFromArray(SAMPLE_PROSPECTS);
      expect(loaded).toHaveLength(3);
    });
  });

  describe("full pipeline run", () => {
    it("enriches, validates, and reports on all prospects", async () => {
      const pipeline = buildEnrichmentPipeline();
      const orchestrator = new PipelineOrchestrator(pipeline, {
        dry_run: true,
      });

      orchestrator.loadProspectsFromArray(SAMPLE_PROSPECTS);
      const report = await orchestrator.run();

      expect(report.total).toBe(3);
      expect(report.enriched).toBe(3);
      // All should pass validation (they have required fields + enrichment data)
      expect(report.validated).toBe(3);
      // Without Clay webhook, validated = pushed
      expect(report.pushed).toBe(3);
      expect(report.failed).toBe(0);
      expect(report.duration_ms).toBeGreaterThanOrEqual(0);
    });

    it("handles enrichment failures gracefully", async () => {
      const pipeline = new EnrichmentPipeline();

      pipeline.addStep({
        name: "failing-step",
        source: "mock",
        required: true,
        fn: async () => {
          throw new Error("API down");
        },
      });

      const orchestrator = new PipelineOrchestrator(pipeline, {
        dry_run: true,
      });

      orchestrator.loadProspectsFromArray(SAMPLE_PROSPECTS);
      const report = await orchestrator.run();

      expect(report.total).toBe(3);
      expect(report.enriched).toBe(0);
      expect(report.failed).toBe(3);
      expect(report.failures).toHaveLength(3);
      expect(report.failures[0].stage).toBe("enrichment");
    });

    it("skips prospects that fail validation", async () => {
      const pipeline = buildEnrichmentPipeline();
      const orchestrator = new PipelineOrchestrator(pipeline, {
        dry_run: true,
      });

      // Include a prospect with no email (will fail required_fields gate)
      const mixedProspects: Prospect[] = [
        ...SAMPLE_PROSPECTS,
        {
          company_name: "No Email Corp",
          company_domain: "noemail.com",
          // Missing contact_email
        },
      ];

      orchestrator.loadProspectsFromArray(mixedProspects);
      const report = await orchestrator.run();

      expect(report.total).toBe(4);
      expect(report.enriched).toBe(4);
      // The no-email prospect should be skipped
      expect(report.validated).toBe(3);
      expect(report.skipped).toBe(1);
    });

    it("reports correct pipeline failure details", async () => {
      const pipeline = buildEnrichmentPipeline();
      const orchestrator = new PipelineOrchestrator(pipeline, {
        dry_run: true,
      });

      orchestrator.loadProspectsFromArray([
        {
          company_name: "Bad Data Corp",
          company_domain: "baddata.com",
          // No email -- will fail validation
        },
      ]);

      const report = await orchestrator.run();

      expect(report.failures).toHaveLength(1);
      expect(report.failures[0].stage).toBe("validation");
      expect(report.failures[0].error).toContain("required_fields");
    });
  });

  describe("with Clay webhook (dry run)", () => {
    it("uses Clay pusher in dry run mode", async () => {
      const pipeline = buildEnrichmentPipeline();
      const orchestrator = new PipelineOrchestrator(pipeline, {
        clay_webhook_url: "https://hooks.clay.com/test",
        dry_run: true,
        batch_delay_ms: 10,
      });

      orchestrator.loadProspectsFromArray(SAMPLE_PROSPECTS);
      const report = await orchestrator.run();

      expect(report.pushed).toBe(3);
      expect(report.failed).toBe(0);
    });
  });
});

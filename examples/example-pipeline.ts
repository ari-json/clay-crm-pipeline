/**
 * Example: Full Clay CRM pipeline run.
 *
 * Demonstrates the complete flow:
 *   1. Load prospects from JSON
 *   2. Enrich via mock data sources (company, contact, government)
 *   3. Validate through quality gates
 *   4. Push to Clay (dry run -- no actual webhook call)
 *   5. Print pipeline report
 *
 * Run with: npx tsx examples/example-pipeline.ts
 */

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  EnrichmentPipeline,
  PipelineOrchestrator,
  CompanyEnricher,
  ContactFinder,
  GovernmentApiClient,
} from "../src/index.js";
import type { Prospect } from "../src/types.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

async function main(): Promise<void> {
  console.log("=".repeat(60));
  console.log("  Clay CRM Pipeline - Example Run");
  console.log("=".repeat(60));
  console.log();

  // --- Initialize data source adapters ---
  const companyEnricher = new CompanyEnricher();
  const contactFinder = new ContactFinder();
  const governmentApi = new GovernmentApiClient();

  // --- Build enrichment pipeline ---
  const enrichmentPipeline = new EnrichmentPipeline();

  // Waterfall: company data (try by domain, fall back to name)
  enrichmentPipeline.addStep({
    name: "company-by-domain",
    source: "company-enricher",
    required: false,
    fn: async (prospect) => {
      if (!prospect.company_domain) return {};
      const data = await companyEnricher.enrich(prospect.company_domain);
      return data ? { company: data } : {};
    },
  });

  enrichmentPipeline.addStep({
    name: "company-by-name",
    source: "company-enricher",
    required: false,
    fn: async (prospect) => {
      const data = await companyEnricher.enrichByName(prospect.company_name);
      return data ? { company: data } : {};
    },
  });

  // Waterfall: contact discovery
  enrichmentPipeline.addStep({
    name: "contact-lookup",
    source: "contact-finder",
    required: false,
    fn: async (prospect) => {
      if (!prospect.company_domain) return {};
      const data = await contactFinder.findPrimary(prospect.company_domain);
      return data ? { contact: data } : {};
    },
  });

  // Parallel: government compliance data
  enrichmentPipeline.addStep({
    name: "government-compliance",
    source: "government-api",
    required: false,
    pattern: "parallel",
    fn: async (prospect) => {
      if (!prospect.company_domain) return {};
      const data = await governmentApi.lookup(prospect.company_domain);
      if (!data) {
        const searchResult = await governmentApi.search(prospect.company_name);
        return searchResult ? { government: searchResult } : {};
      }
      return { government: data };
    },
  });

  console.log(
    `Pipeline configured: ${enrichmentPipeline.getStepCount().total} enrichment steps`
  );
  console.log(
    `  Waterfall: ${enrichmentPipeline.getStepCount().waterfall} steps`
  );
  console.log(
    `  Parallel:  ${enrichmentPipeline.getStepCount().parallel} steps`
  );
  console.log();

  // --- Load prospects ---
  const prospectsPath = join(__dirname, "sample-prospects.json");
  const rawData = await readFile(prospectsPath, "utf-8");
  const prospects: Prospect[] = JSON.parse(rawData);

  console.log(`Loaded ${prospects.length} prospects from sample-prospects.json`);
  console.log();

  // --- Run the pipeline (dry run -- no actual Clay webhook call) ---
  const orchestrator = new PipelineOrchestrator(enrichmentPipeline, {
    clay_webhook_url: "https://hooks.clay.com/example-webhook",
    dry_run: true,
    batch_delay_ms: 100,
    freshness_days: 30,
  });

  orchestrator.loadProspectsFromArray(prospects);

  console.log("Running pipeline (dry run mode)...");
  console.log();

  const report = await orchestrator.run();

  // --- Print report ---
  console.log("-".repeat(60));
  console.log("  Pipeline Report");
  console.log("-".repeat(60));
  console.log(`  Total prospects:    ${report.total}`);
  console.log(`  Enriched:           ${report.enriched}`);
  console.log(`  Validated:          ${report.validated}`);
  console.log(`  Pushed to Clay:     ${report.pushed}`);
  console.log(`  Failed:             ${report.failed}`);
  console.log(`  Skipped:            ${report.skipped}`);
  console.log(`  Duration:           ${report.duration_ms}ms`);
  console.log("-".repeat(60));

  if (report.failures.length > 0) {
    console.log();
    console.log("Failures:");
    for (const failure of report.failures) {
      console.log(
        `  - ${failure.prospect.company_name}: [${failure.stage}] ${failure.error}`
      );
    }
  }

  console.log();
  console.log("Done. In production, prospects would be pushed to Clay via webhook.");
}

main().catch(console.error);

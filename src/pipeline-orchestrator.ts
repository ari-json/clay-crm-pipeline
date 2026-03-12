/**
 * Full pipeline orchestrator.
 *
 * Coordinates the complete flow:
 *   1. Load prospects from JSON or CSV
 *   2. Enrich each prospect via the enrichment pipeline
 *   3. Validate enriched data through quality gates
 *   4. Push passing records to Clay
 *   5. Report results
 */

import { readFile } from "node:fs/promises";
import { ClayPusher, type ClayPusherConfig } from "./clay-pusher.js";
import { EnrichmentPipeline } from "./enrichment-pipeline.js";
import type {
  EnrichedProspect,
  PipelineConfig,
  PipelineFailure,
  PipelineReport,
  Prospect,
} from "./types.js";
import { ValidationGates } from "./validation-gates.js";

export class PipelineOrchestrator {
  private enrichmentPipeline: EnrichmentPipeline;
  private validationGates: ValidationGates;
  private clayPusher: ClayPusher | null;
  private config: PipelineConfig;
  private prospects: Prospect[] = [];

  constructor(
    enrichmentPipeline: EnrichmentPipeline,
    config: PipelineConfig = {}
  ) {
    this.enrichmentPipeline = enrichmentPipeline;
    this.config = config;

    this.validationGates = new ValidationGates({
      freshness_days: config.freshness_days ?? 30,
    });

    // Only create Clay pusher if webhook URL is provided
    if (config.clay_webhook_url) {
      this.clayPusher = new ClayPusher({
        webhook_url: config.clay_webhook_url,
        batch_delay_ms: config.batch_delay_ms ?? 1000,
        max_retries: config.max_retries ?? 3,
        dry_run: config.dry_run ?? false,
      });
    } else {
      this.clayPusher = null;
    }
  }

  /**
   * Load prospects from a JSON file or CSV file.
   * JSON: expects an array of Prospect objects.
   * CSV: expects headers in first row matching Prospect field names.
   */
  async loadProspects(filePath: string): Promise<Prospect[]> {
    const content = await readFile(filePath, "utf-8");

    if (filePath.endsWith(".csv")) {
      this.prospects = parseCsv(content);
    } else {
      this.prospects = JSON.parse(content) as Prospect[];
    }

    return this.prospects;
  }

  /**
   * Load prospects directly from an array (useful for testing / programmatic use).
   */
  loadProspectsFromArray(prospects: Prospect[]): Prospect[] {
    this.prospects = prospects;
    return this.prospects;
  }

  /**
   * Run the full pipeline: enrich -> validate -> push.
   */
  async run(): Promise<PipelineReport> {
    const start = Date.now();
    const failures: PipelineFailure[] = [];
    let enriched = 0;
    let validated = 0;
    let pushed = 0;
    let failed = 0;
    let skipped = 0;

    // Reset duplicate tracking for this run
    this.validationGates.resetDuplicateTracking();

    // Batch of validated prospects to push to Clay
    const toPush: Array<{ prospect: EnrichedProspect; score: number }> = [];

    for (const prospect of this.prospects) {
      // Stage 1: Enrichment
      let enrichedProspect: EnrichedProspect;
      try {
        const result = await this.enrichmentPipeline.run(prospect);
        enrichedProspect = {
          ...prospect,
          enrichment: result.data,
          enriched_at: new Date().toISOString(),
          // Overlay any enriched contact data onto the prospect
          contact_name:
            prospect.contact_name ??
            result.data.contact?.full_name,
          contact_email:
            prospect.contact_email ?? result.data.contact?.email,
          contact_title:
            prospect.contact_title ?? result.data.contact?.title,
        };
        enriched++;
      } catch (error) {
        failed++;
        failures.push({
          prospect,
          stage: "enrichment",
          error: error instanceof Error ? error.message : String(error),
        });
        continue;
      }

      // Stage 2: Validation
      const validation = this.validationGates.validate(enrichedProspect);

      if (!validation.passed) {
        skipped++;
        failures.push({
          prospect,
          stage: "validation",
          error: `Failed gates: ${validation.failed_gates.join(", ")}`,
        });
        continue;
      }

      validated++;
      toPush.push({ prospect: enrichedProspect, score: validation.score });
    }

    // Stage 3: Push to Clay (batch)
    if (this.clayPusher && toPush.length > 0) {
      const pushResults = await this.clayPusher.pushBatch(toPush);

      for (let i = 0; i < pushResults.length; i++) {
        const result = pushResults[i];
        if (result.success) {
          pushed++;
        } else {
          failed++;
          failures.push({
            prospect: toPush[i].prospect,
            stage: "push",
            error: result.error ?? "Unknown push error",
          });
        }
      }
    } else if (!this.clayPusher) {
      // No Clay pusher configured -- count validated as "pushed" in dry mode
      pushed = validated;
    }

    return {
      total: this.prospects.length,
      enriched,
      validated,
      pushed,
      failed,
      skipped,
      duration_ms: Date.now() - start,
      failures,
    };
  }

  /**
   * Get the pipeline report after a run.
   * Alias for run() return -- exists for API symmetry with the spec.
   */
  async getReport(): Promise<PipelineReport> {
    return this.run();
  }
}

// ---------------------------------------------------------------------------
// CSV Parser (simple, no external dependency)
// ---------------------------------------------------------------------------

/**
 * Minimal CSV parser for prospect data.
 * Handles quoted fields and commas within quotes.
 */
function parseCsv(content: string): Prospect[] {
  const lines = content.trim().split("\n");
  if (lines.length < 2) return [];

  const headers = parseCsvLine(lines[0]);
  const prospects: Prospect[] = [];

  for (let i = 1; i < lines.length; i++) {
    const values = parseCsvLine(lines[i]);
    const record: Record<string, string> = {};

    for (let j = 0; j < headers.length; j++) {
      const key = headers[j].trim();
      const value = values[j]?.trim() ?? "";
      if (value) record[key] = value;
    }

    // Only include if there's at least a company name
    if (record.company_name) {
      prospects.push(record as unknown as Prospect);
    }
  }

  return prospects;
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (const char of line) {
    if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === "," && !inQuotes) {
      result.push(current);
      current = "";
    } else {
      current += char;
    }
  }

  result.push(current);
  return result;
}

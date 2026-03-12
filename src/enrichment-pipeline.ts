/**
 * Multi-source data enrichment orchestrator.
 *
 * Supports two enrichment patterns:
 *   - Waterfall: try sources in priority order, stop when data is found
 *   - Parallel: query all sources simultaneously, merge results
 *
 * Each step declares whether it's required or optional.
 * Required step failures cause the entire enrichment to fail.
 * Optional step failures are recorded but don't block the pipeline.
 */

import type {
  EnrichmentData,
  EnrichmentResult,
  EnrichmentStep,
  Prospect,
} from "./types.js";

export class EnrichmentPipeline {
  private waterfallSteps: EnrichmentStep[] = [];
  private parallelSteps: EnrichmentStep[] = [];

  /**
   * Register an enrichment step.
   * Steps run in the order added (within their pattern group).
   */
  addStep(step: EnrichmentStep): this {
    const pattern = step.pattern ?? "waterfall";
    if (pattern === "parallel") {
      this.parallelSteps.push(step);
    } else {
      this.waterfallSteps.push(step);
    }
    return this;
  }

  /**
   * Run all registered enrichment steps against a prospect.
   *
   * Execution order:
   *   1. Waterfall steps (sequential, stop-on-first-hit per category)
   *   2. Parallel steps (concurrent, merge all results)
   *
   * Results are deep-merged so later sources can fill gaps left by earlier ones.
   */
  async run(prospect: Prospect): Promise<EnrichmentResult> {
    const start = Date.now();
    const stepsAttempted: string[] = [];
    const stepsSucceeded: string[] = [];
    const stepsFailed: string[] = [];
    let merged: EnrichmentData = {};

    // Phase 1: Waterfall -- sequential, each step can fill in what's missing
    for (const step of this.waterfallSteps) {
      stepsAttempted.push(step.name);
      try {
        const result = await step.fn(prospect);
        if (result && Object.keys(result).length > 0) {
          merged = deepMerge(merged, result);
          stepsSucceeded.push(step.name);
        } else {
          // Source returned nothing -- not an error, just no data
          stepsFailed.push(step.name);
        }
      } catch (error) {
        stepsFailed.push(step.name);
        if (step.required) {
          throw new EnrichmentError(
            `Required enrichment step "${step.name}" failed: ${errorMessage(error)}`,
            step.name
          );
        }
      }
    }

    // Phase 2: Parallel -- fire all at once, merge results
    if (this.parallelSteps.length > 0) {
      const parallelResults = await Promise.allSettled(
        this.parallelSteps.map(async (step) => {
          stepsAttempted.push(step.name);
          const result = await step.fn(prospect);
          return { step, result };
        })
      );

      for (const outcome of parallelResults) {
        if (outcome.status === "fulfilled") {
          const { step, result } = outcome.value;
          if (result && Object.keys(result).length > 0) {
            merged = deepMerge(merged, result);
            stepsSucceeded.push(step.name);
          } else {
            stepsFailed.push(step.name);
          }
        } else {
          // Find which step failed -- it was added to stepsAttempted in order
          const failedStepIndex =
            stepsAttempted.length - this.parallelSteps.length;
          const failedStep =
            this.parallelSteps[
              parallelResults.indexOf(outcome)
            ];
          if (failedStep) {
            stepsFailed.push(failedStep.name);
            if (failedStep.required) {
              throw new EnrichmentError(
                `Required parallel step "${failedStep.name}" failed: ${outcome.reason}`,
                failedStep.name
              );
            }
          }
        }
      }
    }

    return {
      prospect,
      data: merged,
      steps_attempted: stepsAttempted,
      steps_succeeded: stepsSucceeded,
      steps_failed: stepsFailed,
      duration_ms: Date.now() - start,
    };
  }

  /**
   * Convenience: get current step count for diagnostics.
   */
  getStepCount(): { waterfall: number; parallel: number; total: number } {
    return {
      waterfall: this.waterfallSteps.length,
      parallel: this.parallelSteps.length,
      total: this.waterfallSteps.length + this.parallelSteps.length,
    };
  }

  /**
   * Get results from a completed enrichment (alias for clarity in consumer code).
   */
  getResults(result: EnrichmentResult): EnrichmentData {
    return result.data;
  }
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export class EnrichmentError extends Error {
  constructor(
    message: string,
    public readonly stepName: string
  ) {
    super(message);
    this.name = "EnrichmentError";
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Deep merge two enrichment data objects.
 * Later values win for primitive fields. Objects are merged recursively.
 * Null/undefined values in source do NOT overwrite existing values in target.
 */
function deepMerge(
  target: EnrichmentData,
  source: Partial<EnrichmentData>
): EnrichmentData {
  const result: EnrichmentData = { ...target };

  for (const [key, sourceVal] of Object.entries(source)) {
    if (sourceVal === null || sourceVal === undefined) continue;

    const targetVal = result[key];

    if (
      typeof sourceVal === "object" &&
      !Array.isArray(sourceVal) &&
      typeof targetVal === "object" &&
      targetVal !== null &&
      !Array.isArray(targetVal)
    ) {
      result[key] = deepMerge(
        targetVal as EnrichmentData,
        sourceVal as Partial<EnrichmentData>
      );
    } else {
      result[key] = sourceVal;
    }
  }

  return result;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/**
 * Clay webhook integration.
 *
 * Pushes enriched prospect data to Clay via webhook URL.
 * Production patterns: retry with exponential backoff, batch processing
 * with configurable delay, and payload validation before push.
 */

import axios, { type AxiosError } from "axios";
import type {
  ClayPayload,
  ClayPushResult,
  EnrichedProspect,
} from "./types.js";

const DEFAULT_BATCH_DELAY_MS = 1000;
const DEFAULT_MAX_RETRIES = 3;
const PIPELINE_VERSION = "1.0.0";

export interface ClayPusherConfig {
  webhook_url: string;
  batch_delay_ms?: number;
  max_retries?: number;
  /** When true, validate and format but don't actually POST */
  dry_run?: boolean;
}

export class ClayPusher {
  private config: Required<ClayPusherConfig>;

  constructor(config: ClayPusherConfig) {
    this.config = {
      webhook_url: config.webhook_url,
      batch_delay_ms: config.batch_delay_ms ?? DEFAULT_BATCH_DELAY_MS,
      max_retries: config.max_retries ?? DEFAULT_MAX_RETRIES,
      dry_run: config.dry_run ?? false,
    };
  }

  /**
   * Push a single enriched prospect to Clay.
   * Validates payload, then POSTs with retry logic.
   */
  async push(
    prospect: EnrichedProspect,
    completenessScore: number = 0
  ): Promise<ClayPushResult> {
    const payload = this.buildPayload(prospect, completenessScore);
    const errors = this.validatePayload(payload);

    if (errors.length > 0) {
      return {
        success: false,
        prospect_email: prospect.contact_email,
        error: `Validation failed: ${errors.join("; ")}`,
        retries_used: 0,
      };
    }

    if (this.config.dry_run) {
      return {
        success: true,
        status_code: 200,
        prospect_email: prospect.contact_email,
        retries_used: 0,
      };
    }

    return this.pushWithRetry(payload, prospect.contact_email);
  }

  /**
   * Push a batch of prospects with a configurable delay between each.
   * Returns results for every prospect in order.
   */
  async pushBatch(
    prospects: Array<{ prospect: EnrichedProspect; score: number }>
  ): Promise<ClayPushResult[]> {
    const results: ClayPushResult[] = [];

    for (let i = 0; i < prospects.length; i++) {
      const { prospect, score } = prospects[i];
      const result = await this.push(prospect, score);
      results.push(result);

      // Delay between pushes to avoid rate limiting (skip after last item)
      if (i < prospects.length - 1) {
        await delay(this.config.batch_delay_ms);
      }
    }

    return results;
  }

  /**
   * Validate a Clay payload before sending.
   * Returns an array of error strings (empty = valid).
   */
  validatePayload(payload: ClayPayload): string[] {
    const errors: string[] = [];

    if (!payload.company?.name?.trim()) {
      errors.push("company.name is required");
    }

    if (!payload.contact?.email?.trim()) {
      errors.push("contact.email is required");
    }

    if (payload.contact?.email) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(payload.contact.email)) {
        errors.push(`contact.email format invalid: "${payload.contact.email}"`);
      }
    }

    if (!payload.metadata?.enriched_at) {
      errors.push("metadata.enriched_at is required");
    }

    if (!payload.metadata?.source) {
      errors.push("metadata.source is required");
    }

    return errors;
  }

  // ---------------------------------------------------------------------------
  // Private
  // ---------------------------------------------------------------------------

  private buildPayload(
    prospect: EnrichedProspect,
    completenessScore: number
  ): ClayPayload {
    return {
      company: {
        name: prospect.company_name,
        domain: prospect.company_domain,
        industry: prospect.industry,
      },
      contact: {
        name: prospect.contact_name,
        email: prospect.contact_email,
        title: prospect.contact_title,
      },
      enrichment: prospect.enrichment,
      metadata: {
        source: prospect.source ?? "clay-crm-pipeline",
        enriched_at: prospect.enriched_at,
        pipeline_version: PIPELINE_VERSION,
        completeness_score: completenessScore,
      },
    };
  }

  /**
   * POST with exponential backoff retry.
   * Retries on 5xx and network errors. Does NOT retry on 4xx (client errors).
   */
  private async pushWithRetry(
    payload: ClayPayload,
    prospectEmail?: string
  ): Promise<ClayPushResult> {
    let lastError: string | undefined;

    for (let attempt = 0; attempt <= this.config.max_retries; attempt++) {
      try {
        const response = await axios.post(this.config.webhook_url, payload, {
          headers: { "Content-Type": "application/json" },
          timeout: 10_000,
        });

        return {
          success: true,
          status_code: response.status,
          prospect_email: prospectEmail,
          retries_used: attempt,
        };
      } catch (error) {
        const axiosErr = error as AxiosError;
        const status = axiosErr.response?.status;

        // Don't retry client errors (4xx) -- the request itself is wrong
        if (status && status >= 400 && status < 500) {
          return {
            success: false,
            status_code: status,
            prospect_email: prospectEmail,
            error: `Client error: ${status}`,
            retries_used: attempt,
          };
        }

        lastError = axiosErr.message;

        // Wait before retry with exponential backoff
        if (attempt < this.config.max_retries) {
          await delay(1000 * Math.pow(2, attempt));
        }
      }
    }

    return {
      success: false,
      prospect_email: prospectEmail,
      error: `Failed after ${this.config.max_retries} retries: ${lastError}`,
      retries_used: this.config.max_retries,
    };
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Quality gates that data must pass before entering the CRM.
 *
 * Five gates enforce data quality:
 *   1. Required fields present
 *   2. Email format valid
 *   3. Data freshness (enrichment not stale)
 *   4. Duplicate detection
 *   5. Enrichment completeness scoring
 *
 * Gates run in order. A prospect must pass all gates to proceed.
 */

import type {
  EnrichedProspect,
  ValidationGate,
  ValidationGateResult,
  ValidationResult,
} from "./types.js";

// How many days enrichment data stays valid before we consider it stale
const DEFAULT_FRESHNESS_DAYS = 30;

// Fields that contribute to the completeness score and their weights
const COMPLETENESS_FIELDS: Array<{ path: string; weight: number }> = [
  { path: "company_name", weight: 15 },
  { path: "company_domain", weight: 10 },
  { path: "contact_email", weight: 15 },
  { path: "contact_name", weight: 10 },
  { path: "contact_title", weight: 5 },
  { path: "enrichment.company.revenue_range", weight: 10 },
  { path: "enrichment.company.employee_count", weight: 10 },
  { path: "enrichment.company.industry_code", weight: 5 },
  { path: "enrichment.contact.linkedin_url", weight: 5 },
  { path: "enrichment.government.osha_violations", weight: 5 },
  { path: "industry", weight: 5 },
  { path: "enrichment.company.headquarters", weight: 5 },
];

export class ValidationGates {
  private gates: ValidationGate[];
  private seenEmails: Set<string>;
  private seenDomains: Set<string>;
  private freshnessDays: number;

  constructor(options?: { freshness_days?: number }) {
    this.freshnessDays = options?.freshness_days ?? DEFAULT_FRESHNESS_DAYS;
    this.seenEmails = new Set();
    this.seenDomains = new Set();
    this.gates = this.buildGates();
  }

  /**
   * Run all validation gates on a prospect.
   * Returns pass/fail, completeness score, and per-gate results.
   */
  validate(prospect: EnrichedProspect): ValidationResult {
    const gateResults: ValidationGateResult[] = this.gates.map((gate) =>
      gate.validate(prospect)
    );

    const failedGates = gateResults
      .filter((r) => !r.passed)
      .map((r) => r.gate);

    const score = this.calculateCompletenessScore(prospect);

    return {
      prospect,
      passed: failedGates.length === 0,
      score,
      gates: gateResults,
      failed_gates: failedGates,
    };
  }

  /**
   * Calculate how complete the enrichment data is (0-100).
   * Weighted by field importance.
   */
  getScore(prospect: EnrichedProspect): number {
    return this.calculateCompletenessScore(prospect);
  }

  /**
   * Return names of gates that would fail for this prospect.
   */
  getFailedGates(prospect: EnrichedProspect): string[] {
    return this.gates
      .map((gate) => gate.validate(prospect))
      .filter((r) => !r.passed)
      .map((r) => r.gate);
  }

  /**
   * Reset duplicate tracking (useful between pipeline runs).
   */
  resetDuplicateTracking(): void {
    this.seenEmails.clear();
    this.seenDomains.clear();
  }

  // ---------------------------------------------------------------------------
  // Private
  // ---------------------------------------------------------------------------

  private buildGates(): ValidationGate[] {
    return [
      {
        name: "required_fields",
        description: "Company name and contact email must be present",
        validate: (p: EnrichedProspect): ValidationGateResult => {
          const missing: string[] = [];
          if (!p.company_name?.trim()) missing.push("company_name");
          if (!p.contact_email?.trim()) missing.push("contact_email");

          return {
            gate: "required_fields",
            passed: missing.length === 0,
            reason:
              missing.length > 0
                ? `Missing required fields: ${missing.join(", ")}`
                : undefined,
          };
        },
      },
      {
        name: "email_format",
        description: "Contact email must be a valid format",
        validate: (p: EnrichedProspect): ValidationGateResult => {
          if (!p.contact_email) {
            // If no email, the required_fields gate already catches it
            return { gate: "email_format", passed: true };
          }

          const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
          const valid = emailRegex.test(p.contact_email);

          return {
            gate: "email_format",
            passed: valid,
            reason: valid
              ? undefined
              : `Invalid email format: "${p.contact_email}"`,
          };
        },
      },
      {
        name: "data_freshness",
        description: `Enrichment data must be less than ${this.freshnessDays} days old`,
        validate: (p: EnrichedProspect): ValidationGateResult => {
          if (!p.enriched_at) {
            return {
              gate: "data_freshness",
              passed: false,
              reason: "No enrichment timestamp found",
            };
          }

          const enrichedDate = new Date(p.enriched_at);
          const now = new Date();
          const diffDays =
            (now.getTime() - enrichedDate.getTime()) / (1000 * 60 * 60 * 24);

          const fresh = diffDays <= this.freshnessDays;

          return {
            gate: "data_freshness",
            passed: fresh,
            reason: fresh
              ? undefined
              : `Data is ${Math.round(diffDays)} days old (max: ${this.freshnessDays})`,
          };
        },
      },
      {
        name: "duplicate_detection",
        description: "No duplicate emails or company domains in this batch",
        validate: (p: EnrichedProspect): ValidationGateResult => {
          const email = p.contact_email?.toLowerCase().trim();
          const domain = p.company_domain?.toLowerCase().trim();

          if (email && this.seenEmails.has(email)) {
            return {
              gate: "duplicate_detection",
              passed: false,
              reason: `Duplicate email: ${email}`,
            };
          }

          if (domain && this.seenDomains.has(domain)) {
            return {
              gate: "duplicate_detection",
              passed: false,
              reason: `Duplicate domain: ${domain}`,
            };
          }

          // Track for future checks
          if (email) this.seenEmails.add(email);
          if (domain) this.seenDomains.add(domain);

          return { gate: "duplicate_detection", passed: true };
        },
      },
      {
        name: "enrichment_completeness",
        description: "Enrichment completeness score must be above 30",
        validate: (p: EnrichedProspect): ValidationGateResult => {
          const score = this.calculateCompletenessScore(p);
          const passed = score >= 30;

          return {
            gate: "enrichment_completeness",
            passed,
            reason: passed
              ? undefined
              : `Completeness score ${score}/100 is below minimum threshold of 30`,
          };
        },
      },
    ];
  }

  private calculateCompletenessScore(prospect: EnrichedProspect): number {
    let earned = 0;
    let totalWeight = 0;

    for (const field of COMPLETENESS_FIELDS) {
      totalWeight += field.weight;
      const value = getNestedValue(prospect as unknown as Record<string, unknown>, field.path);
      if (value !== undefined && value !== null && value !== "") {
        earned += field.weight;
      }
    }

    return totalWeight === 0 ? 0 : Math.round((earned / totalWeight) * 100);
  }
}

/**
 * Safely access a nested property by dot-separated path.
 * e.g. getNestedValue(obj, "enrichment.company.revenue_range")
 */
function getNestedValue(obj: Record<string, unknown>, path: string): unknown {
  const parts = path.split(".");
  let current: unknown = obj;

  for (const part of parts) {
    if (current === null || current === undefined) return undefined;
    if (typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }

  return current;
}

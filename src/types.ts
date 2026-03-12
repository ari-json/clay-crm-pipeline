/**
 * Core type definitions for the Clay CRM pipeline.
 *
 * These types model the full lifecycle: raw prospect -> enrichment -> validation -> Clay push.
 */

// ---------------------------------------------------------------------------
// Prospect types
// ---------------------------------------------------------------------------

export interface Prospect {
  company_name: string;
  company_domain?: string;
  contact_name?: string;
  contact_email?: string;
  contact_title?: string;
  industry?: string;
  source?: string;
}

export interface EnrichedProspect extends Prospect {
  enrichment: EnrichmentData;
  enriched_at: string; // ISO date
}

export interface EnrichmentData {
  company?: CompanyEnrichment;
  contact?: ContactEnrichment;
  government?: GovernmentEnrichment;
  [key: string]: unknown;
}

export interface CompanyEnrichment {
  revenue_range?: string;
  employee_count?: number;
  industry_code?: string;
  founded_year?: number;
  headquarters?: string;
  description?: string;
}

export interface ContactEnrichment {
  full_name?: string;
  title?: string;
  email?: string;
  email_pattern?: string;
  linkedin_url?: string;
  phone?: string;
}

export interface GovernmentEnrichment {
  osha_violations?: number;
  osha_last_inspection?: string;
  fda_registrations?: number;
  fda_facility_type?: string;
}

// ---------------------------------------------------------------------------
// Enrichment pipeline types
// ---------------------------------------------------------------------------

export type EnrichmentPattern = "waterfall" | "parallel";

export interface EnrichmentStep {
  name: string;
  source: string;
  fn: (prospect: Prospect) => Promise<Partial<EnrichmentData>>;
  required: boolean;
  pattern?: EnrichmentPattern;
}

export interface EnrichmentResult {
  prospect: Prospect;
  data: EnrichmentData;
  steps_attempted: string[];
  steps_succeeded: string[];
  steps_failed: string[];
  duration_ms: number;
}

// ---------------------------------------------------------------------------
// Validation types
// ---------------------------------------------------------------------------

export interface ValidationGate {
  name: string;
  description: string;
  validate: (prospect: EnrichedProspect) => ValidationGateResult;
}

export interface ValidationGateResult {
  gate: string;
  passed: boolean;
  reason?: string;
}

export interface ValidationResult {
  prospect: EnrichedProspect;
  passed: boolean;
  score: number; // 0-100 enrichment completeness
  gates: ValidationGateResult[];
  failed_gates: string[];
}

// ---------------------------------------------------------------------------
// Clay push types
// ---------------------------------------------------------------------------

export interface ClayPayload {
  company: {
    name: string;
    domain?: string;
    industry?: string;
  };
  contact: {
    name?: string;
    email?: string;
    title?: string;
  };
  enrichment: EnrichmentData;
  metadata: {
    source: string;
    enriched_at: string;
    pipeline_version: string;
    completeness_score: number;
  };
}

export interface ClayPushResult {
  success: boolean;
  status_code?: number;
  prospect_email?: string;
  error?: string;
  retries_used: number;
}

// ---------------------------------------------------------------------------
// Pipeline orchestration types
// ---------------------------------------------------------------------------

export interface PipelineConfig {
  clay_webhook_url?: string;
  batch_delay_ms?: number;
  max_retries?: number;
  freshness_days?: number;
  required_fields?: string[];
  dry_run?: boolean;
}

export interface PipelineReport {
  total: number;
  enriched: number;
  validated: number;
  pushed: number;
  failed: number;
  skipped: number;
  duration_ms: number;
  failures: PipelineFailure[];
}

export interface PipelineFailure {
  prospect: Prospect;
  stage: "enrichment" | "validation" | "push";
  error: string;
}

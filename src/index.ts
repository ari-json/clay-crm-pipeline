/**
 * Clay CRM Pipeline
 *
 * TypeScript toolkit for Clay.com data enrichment and CRM sync pipelines.
 * Multi-source enrichment orchestration, validation gates, and webhook integration.
 *
 * @example
 * ```typescript
 * import {
 *   EnrichmentPipeline,
 *   ValidationGates,
 *   ClayPusher,
 *   PipelineOrchestrator,
 * } from "clay-crm-pipeline";
 * ```
 */

// Core modules
export { ClayPusher, type ClayPusherConfig } from "./clay-pusher.js";
export { EnrichmentPipeline, EnrichmentError } from "./enrichment-pipeline.js";
export { PipelineOrchestrator } from "./pipeline-orchestrator.js";
export { ValidationGates } from "./validation-gates.js";

// Data sources
export { CompanyEnricher } from "./data-sources/company-enricher.js";
export { ContactFinder } from "./data-sources/contact-finder.js";
export { GovernmentApiClient } from "./data-sources/government-api.js";

// Types
export type {
  ClayPayload,
  ClayPushResult,
  CompanyEnrichment,
  ContactEnrichment,
  EnrichedProspect,
  EnrichmentData,
  EnrichmentPattern,
  EnrichmentResult,
  EnrichmentStep,
  GovernmentEnrichment,
  PipelineConfig,
  PipelineFailure,
  PipelineReport,
  Prospect,
  ValidationGate,
  ValidationGateResult,
  ValidationResult,
} from "./types.js";

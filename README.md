# clay-crm-pipeline

TypeScript toolkit for Clay.com data enrichment and CRM sync pipelines.

Multi-source enrichment orchestration, validation gates, batch webhook integration, and pipeline reporting -- extracted from a production system that managed 66K+ contacts with A/B/C tiering across 8 healthcare verticals.

## Architecture

```
                    ┌─────────────────────────────────┐
                    │        Prospect Input            │
                    │   (JSON / CSV / programmatic)    │
                    └──────────────┬──────────────────┘
                                   │
                    ┌──────────────▼──────────────────┐
                    │     Enrichment Pipeline          │
                    │                                  │
                    │  ┌──────────┐  ┌──────────────┐  │
                    │  │ Waterfall│  │   Parallel    │  │
                    │  │  Steps   │  │    Steps      │  │
                    │  └────┬─────┘  └──────┬───────┘  │
                    │       │               │          │
                    │  ┌────▼───────────────▼───────┐  │
                    │  │     Deep Merge Results      │  │
                    │  └────────────────────────────┘  │
                    └──────────────┬──────────────────┘
                                   │
         ┌─────────────────────────▼───────────────────────────┐
         │               Validation Gates                       │
         │                                                      │
         │  Gate 1: Required Fields (company_name, email)       │
         │  Gate 2: Email Format (regex)                        │
         │  Gate 3: Data Freshness (< N days)                   │
         │  Gate 4: Duplicate Detection (email / domain)        │
         │  Gate 5: Enrichment Completeness Score (0-100)       │
         └─────────────────────────┬───────────────────────────┘
                                   │
                    ┌──────────────▼──────────────────┐
                    │         Clay Pusher              │
                    │                                  │
                    │  - Payload validation            │
                    │  - Batch processing (delay)      │
                    │  - Retry + exponential backoff   │
                    │  - Webhook POST                  │
                    └──────────────┬──────────────────┘
                                   │
                    ┌──────────────▼──────────────────┐
                    │       Pipeline Report            │
                    │  total / enriched / validated     │
                    │  pushed / failed / skipped        │
                    └─────────────────────────────────┘
```

## Data Source Adapters

```
  ┌────────────────────┐   ┌────────────────────┐   ┌────────────────────┐
  │  Government API     │   │  Company Enricher   │   │  Contact Finder    │
  │  (OSHA / FDA)       │   │  (Firmographic)     │   │  (People Data)     │
  │                     │   │                     │   │                    │
  │  - OSHA violations  │   │  - Revenue range    │   │  - Name / title    │
  │  - FDA registrations│   │  - Employee count   │   │  - Email / pattern │
  │  - Inspection dates │   │  - Industry code    │   │  - LinkedIn URL    │
  └─────────┬──────────┘   └─────────┬──────────┘   └────────┬───────────┘
            │                        │                        │
            └────────────────────────┼────────────────────────┘
                                     │
                          Enrichment Pipeline
```

## Installation

```bash
git clone https://github.com/ari-json/clay-crm-pipeline.git
cd clay-crm-pipeline
npm install
npm run build
```

## Quick Start

```typescript
import {
  EnrichmentPipeline,
  PipelineOrchestrator,
  CompanyEnricher,
  ContactFinder,
  GovernmentApiClient,
} from "clay-crm-pipeline";

// 1. Set up data source adapters
const companyEnricher = new CompanyEnricher();
const contactFinder = new ContactFinder();
const governmentApi = new GovernmentApiClient();

// 2. Build enrichment pipeline
const pipeline = new EnrichmentPipeline();

pipeline.addStep({
  name: "company-data",
  source: "company-enricher",
  required: false,
  fn: async (prospect) => {
    if (!prospect.company_domain) return {};
    const data = await companyEnricher.enrich(prospect.company_domain);
    return data ? { company: data } : {};
  },
});

pipeline.addStep({
  name: "contact-lookup",
  source: "contact-finder",
  required: false,
  fn: async (prospect) => {
    if (!prospect.company_domain) return {};
    const data = await contactFinder.findPrimary(prospect.company_domain);
    return data ? { contact: data } : {};
  },
});

pipeline.addStep({
  name: "compliance-data",
  source: "government-api",
  required: false,
  pattern: "parallel",
  fn: async (prospect) => {
    if (!prospect.company_domain) return {};
    const data = await governmentApi.lookup(prospect.company_domain);
    return data ? { government: data } : {};
  },
});

// 3. Configure and run
const orchestrator = new PipelineOrchestrator(pipeline, {
  clay_webhook_url: process.env.CLAY_WEBHOOK_URL,
  dry_run: true, // Set to false when ready to push
  batch_delay_ms: 1000,
  freshness_days: 30,
});

orchestrator.loadProspectsFromArray([
  {
    company_name: "Acme Manufacturing",
    company_domain: "acme-manufacturing.com",
    contact_email: "s.chen@acme-manufacturing.com",
  },
]);

const report = await orchestrator.run();
console.log(report);
// { total: 1, enriched: 1, validated: 1, pushed: 1, failed: 0, ... }
```

## Run the Example

```bash
# Full pipeline demo with sample data (no API keys needed)
npm run example
```

## Testing

```bash
npm test
```

Tests cover:
- Enrichment pipeline (waterfall and parallel patterns, deep merge, error handling)
- Validation gates (all 5 gates with passing and failing data)
- Clay pusher (payload validation, batch processing, dry run)
- Pipeline orchestrator (end-to-end with mock data)

## Modules

| Module | Purpose |
|--------|---------|
| `EnrichmentPipeline` | Chain enrichment steps in waterfall or parallel patterns |
| `ValidationGates` | 5 quality gates: required fields, email format, freshness, duplicates, completeness |
| `ClayPusher` | Push to Clay webhooks with retry, backoff, and batch processing |
| `PipelineOrchestrator` | Full pipeline: load -> enrich -> validate -> push -> report |
| `CompanyEnricher` | Mock company firmographic data adapter |
| `ContactFinder` | Mock contact discovery adapter |
| `GovernmentApiClient` | Mock OSHA/FDA compliance data adapter |

## Enrichment Patterns

**Waterfall**: Try data sources in priority order. Each source fills in what previous sources missed. Useful when you have a preferred provider but want fallbacks.

```typescript
pipeline.addStep({ name: "primary", ... });   // Try first
pipeline.addStep({ name: "fallback", ... });   // Fills gaps
```

**Parallel**: Query multiple independent sources simultaneously. Results are deep-merged. Useful for sources that return different categories of data.

```typescript
pipeline.addStep({ name: "compliance", pattern: "parallel", ... });
pipeline.addStep({ name: "technographics", pattern: "parallel", ... });
```

## Production Patterns

This toolkit demonstrates patterns used in production GTM pipelines:

- **Retry with exponential backoff** -- handles transient API failures without overwhelming the provider
- **Batch delay** -- configurable pause between webhook calls to respect rate limits
- **Payload validation** -- catches bad data before it hits the CRM
- **Duplicate detection** -- prevents the same contact from being pushed twice in a batch
- **Completeness scoring** -- weighted scoring (0-100) based on which fields are populated
- **Graceful degradation** -- optional enrichment steps fail silently, required steps halt the pipeline
- **Deep merge** -- later sources fill gaps without overwriting data from earlier sources
- **Dry run mode** -- validate the full pipeline without making actual API calls

## License

MIT

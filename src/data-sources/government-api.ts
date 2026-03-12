/**
 * Mock government data source adapter (OSHA / FDA style).
 *
 * Returns realistic sample data keyed by company domain.
 * No API keys required -- demonstrates the adapter pattern
 * that would wrap real government API clients in production.
 */

import type { GovernmentEnrichment } from "../types.js";

const MOCK_DATA: Record<string, GovernmentEnrichment> = {
  "acme-manufacturing.com": {
    osha_violations: 3,
    osha_last_inspection: "2025-09-14",
    fda_registrations: 0,
    fda_facility_type: undefined,
  },
  "midwest-pharma.com": {
    osha_violations: 0,
    osha_last_inspection: "2025-11-02",
    fda_registrations: 2,
    fda_facility_type: "Drug Manufacturer",
  },
  "sunrise-healthcare.com": {
    osha_violations: 1,
    osha_last_inspection: "2025-06-20",
    fda_registrations: 5,
    fda_facility_type: "Medical Device",
  },
  "pacific-foods.com": {
    osha_violations: 2,
    osha_last_inspection: "2025-08-11",
    fda_registrations: 1,
    fda_facility_type: "Food Processing",
  },
  "greatplains-energy.com": {
    osha_violations: 7,
    osha_last_inspection: "2025-03-30",
    fda_registrations: 0,
    fda_facility_type: undefined,
  },
};

export class GovernmentApiClient {
  private data: Record<string, GovernmentEnrichment>;

  constructor(data?: Record<string, GovernmentEnrichment>) {
    this.data = data ?? MOCK_DATA;
  }

  /**
   * Look up government compliance data by company domain.
   * Simulates network latency with a small delay.
   */
  async lookup(domain: string): Promise<GovernmentEnrichment | null> {
    // Simulate API latency
    await delay(50);

    const normalized = domain.toLowerCase().trim();
    return this.data[normalized] ?? null;
  }

  /**
   * Search by partial company name (fuzzy match on domain keys).
   */
  async search(companyName: string): Promise<GovernmentEnrichment | null> {
    await delay(50);

    const needle = companyName.toLowerCase().replace(/[\s-]+/g, "");
    for (const [domain, data] of Object.entries(this.data)) {
      const domainNormalized = domain.replace(/[\s.-]+/g, "");
      if (domainNormalized.includes(needle) || needle.includes(domainNormalized.replace("com", ""))) {
        return data;
      }
    }
    return null;
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Mock company data enrichment adapter.
 *
 * Returns firmographic data (revenue, headcount, industry) keyed by domain.
 * In production this would wrap Clearbit, ZoomInfo, or similar providers.
 */

import type { CompanyEnrichment } from "../types.js";

const MOCK_DATA: Record<string, CompanyEnrichment> = {
  "acme-manufacturing.com": {
    revenue_range: "$50M-$100M",
    employee_count: 340,
    industry_code: "NAICS-332710",
    founded_year: 1998,
    headquarters: "Detroit, MI",
    description: "Precision metal stamping and fabrication for automotive OEMs.",
  },
  "midwest-pharma.com": {
    revenue_range: "$100M-$500M",
    employee_count: 820,
    industry_code: "NAICS-325412",
    founded_year: 2005,
    headquarters: "Indianapolis, IN",
    description: "Generic pharmaceutical manufacturing and distribution.",
  },
  "sunrise-healthcare.com": {
    revenue_range: "$10M-$50M",
    employee_count: 150,
    industry_code: "NAICS-621111",
    founded_year: 2012,
    headquarters: "Phoenix, AZ",
    description: "Outpatient care clinics specializing in geriatric medicine.",
  },
  "pacific-foods.com": {
    revenue_range: "$500M-$1B",
    employee_count: 2100,
    industry_code: "NAICS-311421",
    founded_year: 1987,
    headquarters: "Portland, OR",
    description: "Organic and natural food processing and distribution.",
  },
  "greatplains-energy.com": {
    revenue_range: "$1B+",
    employee_count: 4500,
    industry_code: "NAICS-221112",
    founded_year: 1952,
    headquarters: "Omaha, NE",
    description: "Regional electric power generation and distribution.",
  },
};

export class CompanyEnricher {
  private data: Record<string, CompanyEnrichment>;

  constructor(data?: Record<string, CompanyEnrichment>) {
    this.data = data ?? MOCK_DATA;
  }

  async enrich(domain: string): Promise<CompanyEnrichment | null> {
    await delay(30);
    const normalized = domain.toLowerCase().trim();
    return this.data[normalized] ?? null;
  }

  /**
   * Fuzzy lookup by company name when domain is unknown.
   */
  async enrichByName(companyName: string): Promise<CompanyEnrichment | null> {
    await delay(30);

    const needle = companyName.toLowerCase().replace(/[\s,.']+/g, "");
    for (const [domain, data] of Object.entries(this.data)) {
      const domainBase = domain.split(".")[0].replace(/-/g, "");
      if (domainBase.includes(needle) || needle.includes(domainBase)) {
        return data;
      }
    }
    return null;
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

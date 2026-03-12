/**
 * Mock contact discovery adapter.
 *
 * Returns contact info keyed by company domain.
 * In production this would wrap Apollo, Hunter.io, or similar contact databases.
 */

import type { ContactEnrichment } from "../types.js";

const MOCK_DATA: Record<string, ContactEnrichment[]> = {
  "acme-manufacturing.com": [
    {
      full_name: "Sarah Chen",
      title: "VP of Operations",
      email: "s.chen@acme-manufacturing.com",
      email_pattern: "{f_initial}.{last}",
      linkedin_url: "https://linkedin.com/in/sarah-chen-ops",
    },
    {
      full_name: "Mike Torres",
      title: "Safety Director",
      email: "m.torres@acme-manufacturing.com",
      email_pattern: "{f_initial}.{last}",
    },
  ],
  "midwest-pharma.com": [
    {
      full_name: "Dr. James Wright",
      title: "Chief Compliance Officer",
      email: "jwright@midwest-pharma.com",
      email_pattern: "{f_initial}{last}",
      linkedin_url: "https://linkedin.com/in/jameswright-cco",
    },
  ],
  "sunrise-healthcare.com": [
    {
      full_name: "Lisa Patel",
      title: "Practice Manager",
      email: "lpatel@sunrise-healthcare.com",
      email_pattern: "{f_initial}{last}",
    },
  ],
  "pacific-foods.com": [
    {
      full_name: "Robert Kim",
      title: "Director of Quality Assurance",
      email: "robert.kim@pacific-foods.com",
      email_pattern: "{first}.{last}",
      linkedin_url: "https://linkedin.com/in/robert-kim-qa",
      phone: "+1-503-555-0142",
    },
  ],
  "greatplains-energy.com": [
    {
      full_name: "Amanda Foster",
      title: "EHS Manager",
      email: "afoster@greatplains-energy.com",
      email_pattern: "{f_initial}{last}",
      linkedin_url: "https://linkedin.com/in/amanda-foster-ehs",
    },
  ],
};

export class ContactFinder {
  private data: Record<string, ContactEnrichment[]>;

  constructor(data?: Record<string, ContactEnrichment[]>) {
    this.data = data ?? MOCK_DATA;
  }

  /**
   * Find contacts at a company by domain.
   * Returns the first (most relevant) contact by default.
   */
  async findPrimary(domain: string): Promise<ContactEnrichment | null> {
    await delay(40);
    const normalized = domain.toLowerCase().trim();
    const contacts = this.data[normalized];
    return contacts?.[0] ?? null;
  }

  /**
   * Find all known contacts at a company domain.
   */
  async findAll(domain: string): Promise<ContactEnrichment[]> {
    await delay(40);
    const normalized = domain.toLowerCase().trim();
    return this.data[normalized] ?? [];
  }

  /**
   * Find contacts by title keyword (across all companies).
   */
  async findByTitle(titleKeyword: string): Promise<ContactEnrichment[]> {
    await delay(60);
    const needle = titleKeyword.toLowerCase();
    const results: ContactEnrichment[] = [];

    for (const contacts of Object.values(this.data)) {
      for (const contact of contacts) {
        if (contact.title?.toLowerCase().includes(needle)) {
          results.push(contact);
        }
      }
    }
    return results;
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

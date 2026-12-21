// Navigation groups are shortcuts, never permissions. Existing route guards still apply.
export const groups = [
  {
    role: "collectors", label: "Collectors", href: "/collabs",
    tools: [
      { href: "/collabs/campaigns", label: "Browse campaigns", short: "Campaigns", description: "See which communities have spots and how to register." },
      { href: "/collabs/my-registrations", label: "My registrations", short: "Registrations", description: "Track entries, wallet checks and draw receipts." },
      { href: "/collabs/eligibility", label: "Collector eligibility", short: "Eligibility", description: "Review a check or request an appeal." },
    ],
  },
  {
    role: "projects", label: "Projects", href: "/collabs?role=projects",
    tools: [
      { href: "/collabs/workspace", label: "Project workspace", short: "Workspace", description: "Set budgets, review requests and reserve spots." },
      { href: "/collabs/intelligence", label: "Community directory", short: "Directory", description: "Find verified communities that fit your budget." },
      { href: "/collabs/eligibility/founder", label: "Eligibility preview", short: "Eligibility", description: "Plan a collector check before registration opens." },
    ],
  },
  {
    role: "communities", label: "Communities", href: "/collabs?role=communities",
    tools: [
      { href: "/collabs/marketplace", label: "Browse marketplace", short: "Marketplace", description: "Find offers and apply for spots for your community." },
      { href: "/collabs/partner", label: "Community inbox", short: "Inbox", description: "Review requests and confirm the terms." },
    ],
  },
] as const;

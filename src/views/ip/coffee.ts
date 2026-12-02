import type { Geo, Lookup } from "@/lib/types";

export interface GithubDbMatch {
  id: string;
  name: string;
  repo: string;
  category: "privacy" | "hosting" | "threat" | "operator" | "infra" | string;
  matched: boolean | null;
  cidr?: string;
  detail?: string;
  updatedCycle?: string;
}

export interface IpOsintConsensus {
  riskScore: number | null;
  trustEstimate: number | null;
  isVpn: boolean;
  isProxy: boolean;
  isTor: boolean;
  isDatacenter: boolean;
  isMobile: boolean;
  isThreat: boolean;
  isCrawler: boolean;
  isBogon: boolean;
  companyName?: string;
  companyType?: string;
  abuserScore?: string;
  cnOperator?: string;
  infraTag?: string;
  sourcesCount: number;
}

export interface IpOsintPayload {
  ip: string;
  checkedAt: string;
  geoSources: Geo[];
  githubDatabases: GithubDbMatch[];
  consensus: IpOsintConsensus;
}

export interface CoffeeIp {
  registered_country_code?: string;
  registered_country?: string;
  is_public_service?: boolean;
  datacenter_name?: string;
  reddit_blocked?: boolean;
  vpn_trace?: unknown;
  ai_verdict?: { label?: string; confidence?: number; reasoning?: string };
  location_history?: {
    country?: string;
    region?: string;
    city?: string;
    seen_at?: number;
  }[];
  asn_history?: { asn?: number; asn_org?: string; seen_at?: number }[];
  company_history?: {
    company_name?: string;
    company_type?: string;
    seen_at?: number;
  }[];
  dc_neighbors?: {
    ip: string;
    country_code?: string;
    city?: string;
    company?: string;
    seen_at?: number;
  }[];
  ip: string;
  cidr?: string;
  trust_score?: number;
  country?: string;
  countryCode?: string;
  region?: string;
  city?: string;
  isp?: string;
  is_bogon?: boolean;
  is_datacenter?: boolean;
  isResidential?: boolean;
  is_vpn?: boolean;
  is_proxy?: boolean;
  is_tor?: boolean;
  is_crawler?: boolean;
  is_abuser?: boolean;
  is_mobile?: boolean;
  company_type?: string;
  company_name?: string;
  abuser_score?: string;
  asn?: number;
  asOrganization?: string;
  asname?: string;
  rdns?: string;
  range?: { first?: string; last?: string; count?: number; prefix?: number };
  asn_kind?: string;
  rpki_status?: string;
  asn_tbps?: string;
  asn_ipv4_count?: number;
  asn_allocated?: string;
  geo_sources?: {
    src?: string;
    country?: string;
    country_code?: string;
    region?: string;
    city?: string;
    lat?: number | null;
    lon?: number | null;
  }[];
  intelligence?: {
    threats?: (string | { label: string; severity?: string })[];
    abuser_level?: string;
    abuser_score_raw?: string;
    rep_threat?: unknown;
  };
  related_domains?: { domain: string; via?: string }[];
}
export interface CoffeeLookup extends Lookup {
  coffee: CoffeeIp;
  osint?: IpOsintPayload;
}
export function coffeeThreatLabels(data: CoffeeIp, riskOnly = false): string[] {
  return (data.intelligence?.threats ?? [])
    .filter(
      (threat) =>
        !riskOnly ||
        typeof threat === "string" ||
        threat.severity?.toLowerCase() !== "info",
    )
    .map((threat) => (typeof threat === "string" ? threat : threat.label))
    .filter(
      (label): label is string =>
        typeof label === "string" && label.trim().length > 0,
    )
    .map((label) => label.trim());
}
export function adaptCoffee(data: CoffeeIp): CoffeeLookup {
  const sources: Geo[] = (data.geo_sources ?? []).map((g) => ({
    ip: data.ip,
    source: `Net.Coffee / ${g.src ?? "—"}`,
    country: g.country,
    country_code: g.country_code,
    region: g.region,
    city: g.city,
    latitude: typeof g.lat === "number" ? g.lat : undefined,
    longitude: typeof g.lon === "number" ? g.lon : undefined,
  }));
  const coordinates = sources.find(
    (g) => g.latitude != null && g.longitude != null,
  );
  return {
    coffee: data,
    geo: {
      ip: data.ip,
      country: data.country,
      country_code: data.countryCode,
      region: data.region,
      city: data.city,
      isp: data.isp,
      asn: data.asn,
      latitude: coordinates?.latitude,
      longitude: coordinates?.longitude,
      source: "Net.Coffee",
    },
    sources,
    risk: {
      available: true,
      source: "Net.Coffee",
      vpn: data.is_vpn,
      proxy: data.is_proxy,
      tor: data.is_tor,
      bot_status: data.is_crawler,
      recent_abuse: data.is_abuser,
    },
  };
}

function toAsnNumber(value: string | number | undefined): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const match = value.match(/(?:AS)?(\d+)/i);
    if (match) return Number(match[1]);
  }
  return undefined;
}

export function mergeCoffeeWithOsint(
  lookup: CoffeeLookup,
  osint?: IpOsintPayload,
): CoffeeLookup {
  if (!osint) return lookup;
  const seenSources = new Set(
    lookup.sources.map((item) => item.source?.toLowerCase()),
  );
  const extraSources = (osint.geoSources ?? []).filter((item) => {
    const key = item.source?.toLowerCase();
    if (!key || seenSources.has(key)) return false;
    seenSources.add(key);
    return true;
  });
  const sources = [...lookup.sources, ...extraSources];
  const coordinates = sources.find(
    (g) => g.latitude != null && g.longitude != null,
  );
  const d = lookup.coffee;
  const c = osint.consensus;
  const coffee: CoffeeIp = {
    ...d,
    country: d.country || extraSources[0]?.country,
    countryCode: d.countryCode || extraSources[0]?.country_code,
    region: d.region || extraSources[0]?.region,
    city: d.city || extraSources[0]?.city,
    isp: d.isp || c.cnOperator || extraSources[0]?.isp,
    asn: d.asn ?? toAsnNumber(extraSources.find((s) => s.asn)?.asn),
    company_name: d.company_name || c.companyName,
    company_type: d.company_type || c.companyType,
    abuser_score: d.abuser_score || c.abuserScore,
    trust_score: d.trust_score ?? c.trustEstimate ?? undefined,
    is_vpn: d.is_vpn ?? c.isVpn,
    is_proxy: d.is_proxy ?? c.isProxy,
    is_tor: d.is_tor ?? c.isTor,
    is_datacenter: d.is_datacenter ?? c.isDatacenter,
    is_mobile: d.is_mobile ?? c.isMobile,
    is_crawler: d.is_crawler ?? c.isCrawler,
    is_abuser: d.is_abuser ?? c.isThreat,
    is_bogon: d.is_bogon ?? c.isBogon,
  };
  return {
    coffee,
    osint,
    geo: {
      ...lookup.geo,
      country: coffee.country,
      country_code: coffee.countryCode,
      region: coffee.region,
      city: coffee.city,
      isp: coffee.isp,
      asn: coffee.asn,
      latitude: lookup.geo.latitude ?? coordinates?.latitude,
      longitude: lookup.geo.longitude ?? coordinates?.longitude,
      source: "Net.Coffee + GitHub OSINT",
    },
    sources,
    risk: {
      available: true,
      source: "Net.Coffee · GitHub OSINT",
      vpn: coffee.is_vpn || c.isVpn,
      proxy: coffee.is_proxy || c.isProxy,
      tor: coffee.is_tor || c.isTor,
      bot_status: coffee.is_crawler || c.isCrawler,
      recent_abuse: coffee.is_abuser || c.isThreat,
    },
  };
}

export function adaptOsintFallback(osint: IpOsintPayload): CoffeeLookup {
  const primary = osint.geoSources[0] ?? { ip: osint.ip };
  const c = osint.consensus;
  const matchedCidr = osint.githubDatabases.find((d) => d.cidr)?.cidr;
  return mergeCoffeeWithOsint(
    adaptCoffee({
      ip: osint.ip,
      cidr: matchedCidr,
      trust_score: c.trustEstimate ?? undefined,
      country: primary.country,
      countryCode: primary.country_code,
      region: primary.region,
      city: primary.city,
      isp: primary.isp || c.cnOperator,
      asn: toAsnNumber(primary.asn),
      company_name: c.companyName || primary.isp,
      company_type: c.companyType,
      abuser_score: c.abuserScore,
      is_vpn: c.isVpn,
      is_proxy: c.isProxy,
      is_tor: c.isTor,
      is_datacenter: c.isDatacenter,
      is_mobile: c.isMobile,
      is_crawler: c.isCrawler,
      is_abuser: c.isThreat,
      is_bogon: c.isBogon,
      isResidential: !c.isDatacenter && !c.isVpn && !c.isProxy && !c.isTor,
    }),
    osint,
  );
}

import { isIP } from "node:net";
import { boundedJson, publicIp } from "./http.js";

const FEED_TTL_MS = 6 * 3600_000;
const FEED_CACHE_SECONDS = 21600;
const API_CACHE_SECONDS = 900;

/** @type {Map<string, { expiresAt: number; data: unknown }>} */
const memoryCache = new Map();

export function ipv4ToUint32(ip) {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let num = 0;
  for (const part of parts) {
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    num = ((num << 8) | n) >>> 0;
  }
  return num;
}

export function ipv6ToBigInt(ip) {
  if (isIP(ip) !== 6) return null;
  const [left, right] = ip.split("::");
  const head = left ? left.split(":") : [];
  const tail = right ? right.split(":") : [];
  const fill = right === undefined ? 0 : 8 - head.length - tail.length;
  if (fill < 0) return null;
  const groups =
    right === undefined
      ? head
      : [...head, ...Array(fill).fill("0"), ...tail];
  if (groups.length !== 8) return null;
  let out = 0n;
  for (const group of groups) {
    out = (out << 16n) + BigInt(`0x${group || "0"}`);
  }
  return out;
}

export function parseIpv4CidrTable(text) {
  /** @type {{ start: number; end: number; cidr: string }[]} */
  const entries = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.split("#")[0].trim().split(/\s+/)[0];
    if (!line) continue;
    const slash = line.indexOf("/");
    const addr = slash === -1 ? line : line.slice(0, slash);
    const prefix = slash === -1 ? 32 : Number(line.slice(slash + 1));
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) continue;
    const num = ipv4ToUint32(addr);
    if (num === null) continue;
    const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
    const start = (num & mask) >>> 0;
    const end = (start | (~mask >>> 0)) >>> 0;
    entries.push({ start, end, cidr: slash === -1 ? `${addr}/32` : line });
  }
  entries.sort((a, b) => a.start - b.start || b.end - a.end);
  /** @type {{ start: number; end: number; cidr: string }[]} */
  const merged = [];
  for (const item of entries) {
    const prev = merged[merged.length - 1];
    if (prev && item.start <= prev.end) {
      if (item.end > prev.end) {
        prev.end = item.end;
      }
    } else {
      merged.push(item);
    }
  }
  return merged;
}

export function matchIpv4Cidr(table, ip) {
  const target = ipv4ToUint32(ip);
  if (target === null || !table.length) return null;
  let lo = 0;
  let hi = table.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const item = table[mid];
    if (target < item.start) hi = mid - 1;
    else if (target > item.end) lo = mid + 1;
    else return item.cidr;
  }
  return null;
}

export function parseIpv6CidrTable(text) {
  /** @type {{ start: bigint; end: bigint; cidr: string }[]} */
  const entries = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.split("#")[0].trim().split(/\s+/)[0];
    if (!line || !line.includes(":")) continue;
    const slash = line.indexOf("/");
    const addr = slash === -1 ? line : line.slice(0, slash);
    const prefix = slash === -1 ? 128 : Number(line.slice(slash + 1));
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 128) continue;
    const num = ipv6ToBigInt(addr);
    if (num === null) continue;
    const hostBits = BigInt(128 - prefix);
    const start = prefix === 128 ? num : (num >> hostBits) << hostBits;
    const end =
      prefix === 128 ? num : start + ((1n << hostBits) - 1n);
    entries.push({ start, end, cidr: slash === -1 ? `${addr}/128` : line });
  }
  entries.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  return entries;
}

export function matchIpv6Cidr(table, ip) {
  const target = ipv6ToBigInt(ip);
  if (target === null || !table.length) return null;
  let lo = 0;
  let hi = table.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const item = table[mid];
    if (target < item.start) hi = mid - 1;
    else if (target > item.end) lo = mid + 1;
    else return item.cidr;
  }
  return null;
}

async function fetchTextCached(url, maxBytes = 1_500_000, timeoutMs = 4200) {
  const now = Date.now();
  const mem = memoryCache.get(url);
  if (mem && mem.expiresAt > now) return /** @type {string} */ (mem.data);

  const edgeCache = globalThis.caches?.default;
  const cacheKey = new Request(url, { method: "GET" });
  const cachedRes = await edgeCache?.match(cacheKey).catch(() => undefined);
  if (cachedRes) {
    const text = await cachedRes.text();
    memoryCache.set(url, { expiresAt: now + FEED_TTL_MS, data: text });
    return text;
  }

  const res = await fetch(url, {
    headers: { "User-Agent": "OU-PING-OSINT/2.0" },
    redirect: "follow",
    signal: AbortSignal.timeout(timeoutMs),
    cf: { cacheEverything: true, cacheTtl: FEED_CACHE_SECONDS },
  });
  if (!res.ok) throw new Error(`Feed ${res.status}`);
  const len = Number(res.headers.get("Content-Length") || 0);
  if (len > maxBytes) {
    await res.body?.cancel();
    throw new Error("Feed too large");
  }
  const text = await res.text();
  if (text.length > maxBytes) throw new Error("Feed too large");

  memoryCache.set(url, { expiresAt: now + FEED_TTL_MS, data: text });
  await edgeCache
    ?.put(
      cacheKey,
      new Response(text, {
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": `public, max-age=${FEED_CACHE_SECONDS}`,
        },
      }),
    )
    .catch(() => {});
  return text;
}

async function loadV4Table(url, maxBytes) {
  const key = `v4:${url}`;
  const now = Date.now();
  const mem = memoryCache.get(key);
  if (mem && mem.expiresAt > now) return mem.data;
  const text = await fetchTextCached(url, maxBytes);
  const table = parseIpv4CidrTable(text);
  memoryCache.set(key, { expiresAt: now + FEED_TTL_MS, data: table });
  return table;
}

async function loadV6Table(url, maxBytes) {
  const key = `v6:${url}`;
  const now = Date.now();
  const mem = memoryCache.get(key);
  if (mem && mem.expiresAt > now) return mem.data;
  const text = await fetchTextCached(url, maxBytes);
  const table = parseIpv6CidrTable(text);
  memoryCache.set(key, { expiresAt: now + FEED_TTL_MS, data: table });
  return table;
}

async function fetchJsonSafe(url, timeoutMs = 3500, extraHeaders = {}) {
  const res = await fetch(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": "OU-PING/2.0",
      ...extraHeaders,
    },
    redirect: "manual",
    signal: AbortSignal.timeout(timeoutMs),
    cf: { cacheEverything: true, cacheTtl: API_CACHE_SECONDS },
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`HTTP ${res.status}`);
  }
  return boundedJson(res, 128_000);
}

async function checkGithubDatabases(ip) {
  const v = isIP(ip);
  const isV4 = v === 4;

  const tasks = isV4
    ? await Promise.allSettled([
        loadV4Table(
          "https://raw.githubusercontent.com/X4BNet/lists_vpn/main/output/vpn/ipv4.txt",
          600_000,
        ).then((t) => matchIpv4Cidr(t, ip)),
        loadV4Table(
          "https://raw.githubusercontent.com/X4BNet/lists_vpn/main/output/datacenter/ipv4.txt",
          1_400_000,
        ).then((t) => matchIpv4Cidr(t, ip)),
        loadV4Table(
          "https://raw.githubusercontent.com/stamparm/ipsum/master/levels/3.txt",
          800_000,
        ).then((t) => matchIpv4Cidr(t, ip)),
        loadV4Table(
          "https://raw.githubusercontent.com/SecOps-Institute/Tor-IP-Addresses/master/tor-exit-nodes.lst",
          250_000,
        ).then((t) => matchIpv4Cidr(t, ip)),
        Promise.allSettled([
          loadV4Table(
            "https://raw.githubusercontent.com/gaoyifan/china-operator-ip/ip-lists/chinanet.txt",
            200_000,
          ).then((t) => ({ name: "中国电信 ChinaNet", cidr: matchIpv4Cidr(t, ip) })),
          loadV4Table(
            "https://raw.githubusercontent.com/gaoyifan/china-operator-ip/ip-lists/unicom.txt",
            150_000,
          ).then((t) => ({ name: "中国联通 Unicom", cidr: matchIpv4Cidr(t, ip) })),
          loadV4Table(
            "https://raw.githubusercontent.com/gaoyifan/china-operator-ip/ip-lists/cmcc.txt",
            150_000,
          ).then((t) => ({ name: "中国移动 CMCC", cidr: matchIpv4Cidr(t, ip) })),
          loadV4Table(
            "https://raw.githubusercontent.com/gaoyifan/china-operator-ip/ip-lists/cernet.txt",
            100_000,
          ).then((t) => ({ name: "中国教育网 CERNET", cidr: matchIpv4Cidr(t, ip) })),
        ]),
        Promise.allSettled([
          loadV4Table("https://www.cloudflare.com/ips-v4", 16_000).then((t) => ({
            name: "Cloudflare Anycast",
            cidr: matchIpv4Cidr(t, ip),
          })),
          loadV4Table("https://core.telegram.org/resources/cidr.txt", 16_000).then(
            (t) => ({ name: "Telegram DC Core", cidr: matchIpv4Cidr(t, ip) }),
          ),
        ]),
      ])
    : await Promise.allSettled([
        Promise.resolve(undefined),
        Promise.resolve(undefined),
        Promise.resolve(undefined),
        loadV6Table(
          "https://raw.githubusercontent.com/SecOps-Institute/Tor-IP-Addresses/master/tor-exit-nodes.lst",
          250_000,
        ).then((t) => matchIpv6Cidr(t, ip)),
        Promise.allSettled([
          loadV6Table(
            "https://raw.githubusercontent.com/gaoyifan/china-operator-ip/ip-lists/chinanet6.txt",
            200_000,
          ).then((t) => ({ name: "中国电信 ChinaNet IPv6", cidr: matchIpv6Cidr(t, ip) })),
          loadV6Table(
            "https://raw.githubusercontent.com/gaoyifan/china-operator-ip/ip-lists/unicom6.txt",
            150_000,
          ).then((t) => ({ name: "中国联通 Unicom IPv6", cidr: matchIpv6Cidr(t, ip) })),
          loadV6Table(
            "https://raw.githubusercontent.com/gaoyifan/china-operator-ip/ip-lists/cmcc6.txt",
            150_000,
          ).then((t) => ({ name: "中国移动 CMCC IPv6", cidr: matchIpv6Cidr(t, ip) })),
          loadV6Table(
            "https://raw.githubusercontent.com/gaoyifan/china-operator-ip/ip-lists/cernet6.txt",
            100_000,
          ).then((t) => ({ name: "中国教育网 CERNET IPv6", cidr: matchIpv6Cidr(t, ip) })),
        ]),
        Promise.allSettled([
          loadV6Table("https://www.cloudflare.com/ips-v6", 16_000).then((t) => ({
            name: "Cloudflare Anycast IPv6",
            cidr: matchIpv6Cidr(t, ip),
          })),
          loadV6Table("https://core.telegram.org/resources/cidr.txt", 16_000).then(
            (t) => ({ name: "Telegram DC Core IPv6", cidr: matchIpv6Cidr(t, ip) }),
          ),
        ]),
      ]);

  const [vpnRes, dcRes, ipsumRes, torRes, cnRes, infraRes] = tasks;

  const cnList =
    cnRes.status === "fulfilled"
      ? cnRes.value
          .filter((r) => r.status === "fulfilled")
          .map((r) => r.value)
      : [];
  const cnHit = cnList.find((item) => item.cidr);
  const cnAvailable = cnList.length > 0;

  const infraList =
    infraRes.status === "fulfilled"
      ? infraRes.value
          .filter((r) => r.status === "fulfilled")
          .map((r) => r.value)
      : [];
  const infraHit = infraList.find((item) => item.cidr);
  const infraAvailable = infraList.length > 0;

  const vpnCidr = vpnRes.status === "fulfilled" ? vpnRes.value : undefined;
  const dcCidr = dcRes.status === "fulfilled" ? dcRes.value : undefined;
  const ipsumCidr = ipsumRes.status === "fulfilled" ? ipsumRes.value : undefined;
  const torCidr = torRes.status === "fulfilled" ? torRes.value : undefined;

  const databases = [
    {
      id: "x4bnet-vpn",
      name: "X4BNet VPN 出口库",
      repo: "https://github.com/X4BNet/lists_vpn",
      category: "privacy",
      matched: !isV4 ? null : vpnRes.status === "fulfilled" ? Boolean(vpnCidr) : null,
      cidr: vpnCidr || undefined,
      detail: !isV4
        ? "仅覆盖 IPv4 段"
        : vpnCidr
          ? `命中 VPN 地址段 ${vpnCidr}`
          : "未命中已知商业 VPN 出口段",
      updatedCycle: "每日同步",
    },
    {
      id: "x4bnet-dc",
      name: "X4BNet 机房 CIDR 库",
      repo: "https://github.com/X4BNet/lists_vpn",
      category: "hosting",
      matched: !isV4 ? null : dcRes.status === "fulfilled" ? Boolean(dcCidr) : null,
      cidr: dcCidr || undefined,
      detail: !isV4
        ? "仅覆盖 IPv4 段"
        : dcCidr
          ? `命中云厂商 / 托管机房段 ${dcCidr}`
          : "未命中公开云机房 CIDR 段",
      updatedCycle: "每日同步",
    },
    {
      id: "stamparm-ipsum",
      name: "IPsum 多源威胁黑名单 (L3+)",
      repo: "https://github.com/stamparm/ipsum",
      category: "threat",
      matched: !isV4
        ? null
        : ipsumRes.status === "fulfilled"
          ? Boolean(ipsumCidr)
          : null,
      cidr: ipsumCidr || undefined,
      detail: !isV4
        ? "仅覆盖 IPv4 情报源"
        : ipsumCidr
          ? "被 ≥3 个独立安全蜜罐/黑名单标记"
          : "未出现在 30+ 聚合威胁源高危列表",
      updatedCycle: "每日同步",
    },
    {
      id: "secops-tor",
      name: "SecOps Tor 出口节点库",
      repo: "https://github.com/SecOps-Institute/Tor-IP-Addresses",
      category: "privacy",
      matched: torRes.status === "fulfilled" ? Boolean(torCidr) : null,
      cidr: torCidr || undefined,
      detail: torCidr ? "命中活跃 Tor 匿名出口节点" : "非活跃 Tor 出口节点",
      updatedCycle: "每日同步",
    },
    {
      id: "gaoyifan-cn-isp",
      name: "中国运营商 BGP 路由库",
      repo: "https://github.com/gaoyifan/china-operator-ip",
      category: "operator",
      matched: cnAvailable ? Boolean(cnHit) : null,
      cidr: cnHit?.cidr || undefined,
      detail: cnHit
        ? `${cnHit.name} (${cnHit.cidr})`
        : "非中国大陆骨干运营商直连宣告段",
      updatedCycle: "每日同步",
    },
    {
      id: "official-anycast",
      name: "Cloudflare / Telegram 官方段",
      repo: "https://www.cloudflare.com/ips/",
      category: "infra",
      matched: infraAvailable ? Boolean(infraHit) : null,
      cidr: infraHit?.cidr || undefined,
      detail: infraHit
        ? `${infraHit.name} (${infraHit.cidr})`
        : "非 Cloudflare / Telegram 核心任播段",
      updatedCycle: "实时同步",
    },
  ];

  return {
    databases,
    cnOperator: cnHit?.name,
    infraTag: infraHit?.name,
    vpnHit: Boolean(vpnCidr),
    dcHit: Boolean(dcCidr),
    threatHit: Boolean(ipsumCidr),
    torHit: Boolean(torCidr),
  };
}

function parseAsnNumber(val) {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    const m = val.match(/(?:AS)?(\d+)/i);
    if (m) return Number(m[1]);
  }
  return undefined;
}

async function queryMultiEngines(ip) {
  const isV4 = isIP(ip) === 4;
  const enc = encodeURIComponent(ip);

  const [ipqueryRes, ipapiRes, ipbotRes, ipsbRes, freeipRes, cnRes] =
    await Promise.allSettled([
      fetchJsonSafe(`https://api.ipquery.io/${enc}?format=json`),
      fetchJsonSafe(`https://api.ipapi.is/?q=${enc}`),
      fetchJsonSafe(`https://api.ipbot.net/api/ip/lookup/${enc}`, 3500, {
        Origin: "https://ip.huzhihui.com",
      }),
      fetchJsonSafe(`https://api.ip.sb/geoip/${enc}`),
      fetchJsonSafe(`https://free.freeipapi.com/api/json/${enc}`),
      isV4
        ? fetchJsonSafe(`https://ip9.com.cn/get?ip=${enc}`)
        : fetchJsonSafe(`https://ip.zxinc.org/api.php?type=json&ip=${enc}`),
    ]);

  /** @type {Record<string, unknown>[]} */
  const geoSources = [];
  let riskFromIpquery = null;
  let riskFromIpapi = null;

  if (ipqueryRes.status === "fulfilled" && ipqueryRes.value?.location) {
    const d = ipqueryRes.value;
    geoSources.push({
      ip,
      source: "ipquery.io (OpenAPI)",
      country: d.location.country || undefined,
      country_code: d.location.country_code || undefined,
      region: d.location.state || undefined,
      city: d.location.city || undefined,
      isp: d.isp?.isp || d.isp?.org || undefined,
      asn: parseAsnNumber(d.isp?.asn),
      latitude:
        typeof d.location.latitude === "number"
          ? Number(d.location.latitude.toFixed(4))
          : undefined,
      longitude:
        typeof d.location.longitude === "number"
          ? Number(d.location.longitude.toFixed(4))
          : undefined,
      timezone: d.location.timezone || undefined,
    });
    if (d.risk && typeof d.risk === "object") {
      riskFromIpquery = {
        riskScore:
          typeof d.risk.risk_score === "number" ? d.risk.risk_score : null,
        isMobile: Boolean(d.risk.is_mobile),
        isVpn: Boolean(d.risk.is_vpn),
        isTor: Boolean(d.risk.is_tor),
        isProxy: Boolean(d.risk.is_proxy),
        isDatacenter: Boolean(d.risk.is_datacenter),
      };
    }
  }

  if (ipapiRes.status === "fulfilled" && ipapiRes.value?.ip) {
    const d = ipapiRes.value;
    const loc = d.location && typeof d.location === "object" ? d.location : d;
    const compName =
      typeof d.company === "string"
        ? d.company
        : typeof d.company?.name === "string"
          ? d.company.name
          : undefined;
    const asnRaw =
      typeof d.asn === "string" || typeof d.asn === "number"
        ? d.asn
        : d.asn?.asn;
    geoSources.push({
      ip,
      source: "ipapi.is",
      country: loc.country || d.country || undefined,
      country_code: loc.country_code || undefined,
      region: loc.state || d.region || undefined,
      city: loc.city || d.city || undefined,
      isp: compName || d.asn?.org || undefined,
      asn: parseAsnNumber(asnRaw),
      latitude:
        typeof (loc.latitude ?? d.lat) === "number"
          ? Number((loc.latitude ?? d.lat).toFixed(4))
          : undefined,
      longitude:
        typeof (loc.longitude ?? d.lon) === "number"
          ? Number((loc.longitude ?? d.lon).toFixed(4))
          : undefined,
      timezone: loc.timezone || d.timezone || undefined,
    });
    if (
      typeof d.is_vpn === "boolean" ||
      typeof d.is_datacenter === "boolean" ||
      typeof d.is_bogon === "boolean"
    ) {
      riskFromIpapi = {
        isBogon: Boolean(d.is_bogon),
        isDatacenter: Boolean(d.is_datacenter),
        isVpn: Boolean(d.is_vpn),
        isProxy: Boolean(d.is_proxy),
        isTor: Boolean(d.is_tor),
        isCrawler: Boolean(d.is_crawler),
        isAbuser: Boolean(d.is_abuser),
        isMobile: Boolean(d.is_mobile),
        companyType:
          typeof d.company?.type === "string" ? d.company.type : undefined,
        companyName: compName,
        abuserScore:
          typeof d.company?.abuser_score === "string"
            ? d.company.abuser_score
            : undefined,
      };
    }
  }

  if (ipbotRes.status === "fulfilled" && ipbotRes.value?.geo) {
    const g = ipbotRes.value.geo;
    geoSources.push({
      ip,
      source: `DB-IP Lite (${g.source || "IPBot"})`,
      country: g.country || undefined,
      country_code: g.country_code ? String(g.country_code).toUpperCase() : undefined,
      region: g.region || undefined,
      city: g.city || undefined,
      isp: g.isp || undefined,
      asn: parseAsnNumber(g.asn),
      latitude: typeof g.latitude === "number" ? g.latitude : undefined,
      longitude: typeof g.longitude === "number" ? g.longitude : undefined,
      timezone: g.timezone || undefined,
    });
  }

  if (ipsbRes.status === "fulfilled" && ipsbRes.value?.ip) {
    const g = ipsbRes.value;
    geoSources.push({
      ip,
      source: "ip.sb",
      country: g.country || undefined,
      country_code: g.country_code || undefined,
      region: g.region || undefined,
      city: g.city || undefined,
      isp: g.isp || g.organization || undefined,
      asn: parseAsnNumber(g.asn),
      latitude: typeof g.latitude === "number" ? g.latitude : undefined,
      longitude: typeof g.longitude === "number" ? g.longitude : undefined,
      timezone: g.timezone || undefined,
    });
  }

  if (freeipRes.status === "fulfilled" && freeipRes.value?.ipAddress) {
    const g = freeipRes.value;
    geoSources.push({
      ip,
      source: "FreeIPAPI",
      country: g.countryName || undefined,
      country_code: g.countryCode || undefined,
      region: g.regionName || undefined,
      city: g.cityName || undefined,
      latitude: typeof g.latitude === "number" ? g.latitude : undefined,
      longitude: typeof g.longitude === "number" ? g.longitude : undefined,
    });
  }

  if (cnRes.status === "fulfilled" && cnRes.value) {
    if (isV4 && cnRes.value.ret === 200 && cnRes.value.data) {
      const g = cnRes.value.data;
      if (g.country || g.prov || g.city) {
        geoSources.push({
          ip,
          source: "IP9 中国高精度库",
          country: g.country || undefined,
          country_code: g.country_code ? String(g.country_code).toUpperCase() : undefined,
          region: g.prov || undefined,
          city: [g.city, g.area].filter(Boolean).join(" ") || undefined,
          isp: g.isp || undefined,
          latitude: g.lat && !Number.isNaN(Number(g.lat)) ? Number(g.lat) : undefined,
          longitude: g.lng && !Number.isNaN(Number(g.lng)) ? Number(g.lng) : undefined,
        });
      }
    } else if (!isV4 && cnRes.value.code === 0 && cnRes.value.data) {
      const g = cnRes.value.data;
      if (g.country || g.local) {
        geoSources.push({
          ip,
          source: "ZXINC IPv6 地理库",
          country: g.country || undefined,
          isp: g.local ? String(g.local).replace(/\t+/g, " · ") : undefined,
        });
      }
    }
  }

  return { geoSources, riskFromIpquery, riskFromIpapi };
}

export async function ipOsint(rawValue, origin) {
  const ip = publicIp(rawValue);
  const edgeCache = globalThis.caches?.default;
  const cacheKey = new Request(
    `${origin}/api/ip/osint/${encodeURIComponent(ip)}?v=1`,
  );
  const cached = await edgeCache?.match(cacheKey).catch(() => undefined);
  if (cached) return cached;

  const [gh, engines] = await Promise.all([
    checkGithubDatabases(ip),
    queryMultiEngines(ip),
  ]);

  const iq = engines.riskFromIpquery;
  const ia = engines.riskFromIpapi;

  const isVpn = Boolean(gh.vpnHit || iq?.isVpn || ia?.isVpn);
  const isProxy = Boolean(iq?.isProxy || ia?.isProxy);
  const isTor = Boolean(gh.torHit || iq?.isTor || ia?.isTor);
  const isDatacenter = Boolean(gh.dcHit || iq?.isDatacenter || ia?.isDatacenter);
  const isMobile = Boolean(iq?.isMobile || ia?.isMobile);
  const isThreat = Boolean(gh.threatHit || ia?.isAbuser);

  const payload = {
    ip,
    checkedAt: new Date().toISOString(),
    geoSources: engines.geoSources,
    githubDatabases: gh.databases,
    consensus: {
      riskScore: iq?.riskScore ?? null,
      trustEstimate:
        iq?.riskScore != null ? Math.max(0, Math.min(100, 100 - iq.riskScore)) : null,
      isVpn,
      isProxy,
      isTor,
      isDatacenter,
      isMobile,
      isThreat,
      isCrawler: Boolean(ia?.isCrawler),
      isBogon: Boolean(ia?.isBogon),
      companyName: ia?.companyName,
      companyType: ia?.companyType,
      abuserScore: ia?.abuserScore,
      cnOperator: gh.cnOperator,
      infraTag: gh.infraTag,
      sourcesCount:
        engines.geoSources.length +
        gh.databases.filter((d) => d.matched !== null).length,
    },
  };

  const response = Response.json(payload, {
    headers: {
      "Cache-Control": `public, max-age=${API_CACHE_SECONDS}`,
      "X-Content-Type-Options": "nosniff",
    },
  });
  await edgeCache?.put(cacheKey, response.clone()).catch(() => {});
  return response;
}

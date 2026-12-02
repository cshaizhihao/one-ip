import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ipOsint,
  matchIpv4Cidr,
  matchIpv6Cidr,
  parseIpv4CidrTable,
  parseIpv6CidrTable,
} from "../public/worker/ip-osint.js";
import { adaptOsintFallback, mergeCoffeeWithOsint, adaptCoffee } from "../src/views/ip/coffee.ts";

test("IPv4 and IPv6 CIDR binary search tables match exact and subnet ranges", () => {
  const v4 = parseIpv4CidrTable(`
    # comment
    173.245.48.0/20
    1.12.16.0/20
    8.8.8.8
  `);
  assert.equal(matchIpv4Cidr(v4, "173.245.50.12"), "173.245.48.0/20");
  assert.equal(matchIpv4Cidr(v4, "8.8.8.8"), "8.8.8.8/32");
  assert.equal(matchIpv4Cidr(v4, "9.9.9.9"), null);

  const v6 = parseIpv6CidrTable(`
    2606:4700::/32
    2400:3200::1/128
  `);
  assert.equal(matchIpv6Cidr(v6, "2606:4700:4700::1111"), "2606:4700::/32");
  assert.equal(matchIpv6Cidr(v6, "2400:3200::1"), "2400:3200::1/128");
  assert.equal(matchIpv6Cidr(v6, "2001:4860:4860::8888"), null);
});

test("ipOsint aggregates GitHub CIDR databases and multi-engine GeoIP sources", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const s = String(url);
    if (s.includes("chinanet.txt")) return new Response("114.114.114.0/24\n");
    if (s.includes("raw.githubusercontent.com") || s.includes("cloudflare.com/ips") || s.includes("telegram.org"))
      return new Response("198.51.100.0/24\n");
    if (s.includes("api.ipquery.io")) {
      return Response.json({
        ip: "114.114.114.114",
        isp: { asn: "AS4134", org: "Chinanet", isp: "Chinanet" },
        location: { country: "China", country_code: "CN", state: "Jiangsu", city: "Nanjing", latitude: 32.06, longitude: 118.79 },
        risk: { risk_score: 5, is_vpn: false, is_proxy: false, is_tor: false, is_datacenter: false, is_mobile: false },
      });
    }
    if (s.includes("ip9.com.cn")) {
      return Response.json({
        ret: 200,
        data: { ip: "114.114.114.114", country: "中国", country_code: "cn", prov: "江苏", city: "南京", isp: "114DNS", lat: "32.04", lng: "118.77" },
      });
    }
    return new Response("unavailable", { status: 503 });
  };
  try {
    const res = await ipOsint("114.114.114.114", "https://www.seekping.com");
    const body = await res.json();
    assert.equal(body.ip, "114.114.114.114");
    assert.equal(body.consensus.cnOperator, "中国电信 ChinaNet");
    assert.ok(body.geoSources.length >= 2);
    const merged = mergeCoffeeWithOsint(adaptCoffee({ ip: "114.114.114.114", trust_score: 92 }), body);
    assert.ok(merged.sources.length >= 2);
    const fallback = adaptOsintFallback(body);
    assert.equal(fallback.coffee.ip, "114.114.114.114");
    assert.equal(fallback.coffee.trust_score, 95);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

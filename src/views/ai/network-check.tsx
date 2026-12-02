import { type ReactNode, useState } from "react";
import { CountryFlag } from "@/components/country-flag";
import { LatencyBadge } from "@/components/latency-badge";
import { SiteLogo } from "@/components/site-logo";
import { IpText, Pending } from "@/components/toolkit";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import {
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableRow,
  TableCell,
} from "@/components/ui/table";
import { useSortAnimation } from "@/hooks/use-sort-animation";
import { t } from "@/i18n";
import { trace } from "@/lib/network";
import { withDetectionAnimation } from "@/views/browser/with-feedback";
import { getGeo } from "@/views/home/api";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Info } from "lucide-react";
import { toast } from "sonner";
import { aiPlatforms } from "./platforms";
import { probeAiDomain } from "./probe";

const EXTRA_TRACE_DOMAINS: Record<string, string> = {
  "anthropic.com": "anthropic.com",
  "api.openai.com": "api.openai.com",
};

function resolveTraceDomain(domain: string): string | undefined {
  const matched = aiPlatforms.find((platform) => platform.domain === domain);
  if (matched?.traceDomain) return matched.traceDomain;
  return EXTRA_TRACE_DOMAINS[domain];
}

export function AiNetworkCheck({
  domains,
  children,
  title,
}: {
  domains: string[];
  children?: ReactNode;
  title?: string;
}) {
  const [refreshing, setRefreshing] = useState(false);
  const query = useQuery({
    queryKey: ["ai-network", "v3", ...domains],
    queryFn: ({ signal }) =>
      Promise.all(domains.map((domain) => probeAiDomain(domain, signal))),
    staleTime: 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const traceTargets = domains.map((domain) => resolveTraceDomain(domain));
  const platforms = domains.map((domain) =>
    aiPlatforms.find((platform) => platform.domain === domain),
  );
  const exits = useQueries({
    queries: domains.map((domain, index) => {
      const traceDomain = traceTargets[index];
      return {
        queryKey: [platforms[index]?.id ?? domain, "exit"],
        enabled: Boolean(traceDomain),
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          trace(traceDomain!, signal),
        staleTime: 60_000,
        retry: false,
        refetchOnWindowFocus: false,
      };
    }),
  });

  const uniqueIps = [
    ...new Set(
      exits.flatMap((exit) => (exit.data?.ip ? [exit.data.ip] : [])),
    ),
  ];
  const geoQueries = useQueries({
    queries: uniqueIps.map((ip) => ({
      queryKey: ["geoip", ip],
      queryFn: ({ signal }: { signal: AbortSignal }) => getGeo(ip, signal),
      staleTime: 300_000,
      retry: false,
      refetchOnWindowFocus: false,
    })),
  });
  const geoByIp = new Map(
    uniqueIps.map((ip, index) => [ip, geoQueries[index]]),
  );

  const busy =
    refreshing || query.isFetching || exits.some((exit) => exit.isFetching);
  const orderedDomains = domains.map((domain, index) => ({
    domain,
    traceDomain: traceTargets[index],
    result: query.data?.[index],
    exit: exits[index],
  }));
  if (!busy && query.data)
    orderedDomains.sort(
      (a, b) => (a.result?.median ?? Infinity) - (b.result?.median ?? Infinity),
    );
  const sortRef = useSortAnimation(
    orderedDomains.map(({ domain }) => domain).join("|"),
  );
  return (
    <Card className="ai-network-check">
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <CardTitle>{title ?? t("网络连通性")}</CardTitle>
          <button
            type="button"
            className="shrink-0 text-xs font-normal text-primary underline-offset-4 enabled:hover:underline"
            disabled={busy}
            onClick={async () => {
              setRefreshing(true);
              try {
                const [next] = await withDetectionAnimation(() =>
                  Promise.all([
                    query.refetch({ throwOnError: true }),
                    ...exits
                      .filter((_, index) => Boolean(traceTargets[index]))
                      .map((exit) => exit.refetch()),
                  ]),
                );
                if (next.data?.every((result) => result.median != null))
                  toast.success(t("网络检测完成"));
                else toast.warning(t("检测完成，部分站点未获取到响应"));
              } catch {
                toast.error(t("网络检测失败，请重试"));
              } finally {
                setRefreshing(false);
              }
            }}
          >
            {busy ? <Pending>{t("检测中…")}</Pending> : t("重新检测")}
          </button>
        </div>
      </CardHeader>
      <CardContent>
        <div ref={sortRef}>
          <Table className="ai-connectivity-table">
            <TableHeader>
              <TableRow>
                <TableHead>{t("域名")}</TableHead>
                <TableHead>{t("出口 IP · 运营商 / ASN")}</TableHead>
                <TableHead className="text-right">{t("延迟")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orderedDomains.map(({ domain, traceDomain, result, exit }) => {
                const ip = exit.data?.ip;
                const geoState = ip ? geoByIp.get(ip) : undefined;
                const geo = geoState?.data;
                const asnLabel = geo?.asn
                  ? `AS${String(geo.asn).replace(/^AS/i, "")}`
                  : undefined;
                const ispAsnText = [geo?.isp, asnLabel]
                  .filter(Boolean)
                  .join(" · ");
                const fullGeoTooltip = [
                  geo?.country ?? exit.data?.country_code,
                  geo?.region,
                  geo?.city,
                  geo?.isp,
                  asnLabel,
                ]
                  .filter(Boolean)
                  .filter((v, i, all) => all.indexOf(v) === i)
                  .join(" · ");
                const isGoogleDomain = domain.endsWith("google.com");

                return (
                  <TableRow key={domain} data-sort-id={domain}>
                    <TableCell className="ai-connectivity-site">
                      <span className="flex min-w-0 items-center gap-2 font-medium">
                        <SiteLogo website={`https://${domain}`} />
                        <span>{domain}</span>
                      </span>
                    </TableCell>
                    <TableCell className="ai-connectivity-exit">
                      <span className="text-muted-foreground sm:hidden">
                        {t("出口 IP：")}{" "}
                      </span>
                      {exit.isFetching ? (
                        <Pending>{t("检测中…")}</Pending>
                      ) : ip ? (
                        <span
                          className="ai-exit-detail"
                          title={fullGeoTooltip || undefined}
                        >
                          <span className="ai-exit-ip-group">
                            <CountryFlag
                              code={
                                geo?.country_code ?? exit.data?.country_code
                              }
                            />
                            <IpText ip={ip} />
                          </span>
                          {geoState?.isPending ? (
                            <span className="ai-exit-asn-muted">
                              <Pending>{t("查归属…")}</Pending>
                            </span>
                          ) : ispAsnText ? (
                            <span className="ai-exit-asn-badge">
                              {ispAsnText}
                            </span>
                          ) : null}
                        </span>
                      ) : !traceDomain ? (
                        <span
                          className="ai-exit-no-echo"
                          title={t(
                            "该站点采用自有边缘网络（非 Cloudflare），未开放浏览器跨域回显客户端出口 IP；右侧延迟正常即代表网络可达。",
                          )}
                        >
                          <Info size={12} aria-hidden="true" />
                          <span>
                            {isGoogleDomain
                              ? t("Google 自有边缘 · 不回显出口")
                              : t("自有边缘 · 不回显出口")}
                          </span>
                        </span>
                      ) : (
                        <span
                          className="text-xs text-muted-foreground"
                          title={t("未获取到出口，可能受跨域或连接拦截影响。")}
                        >
                          {t("出口探测受阻")}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="ai-connectivity-latency text-right">
                      {query.isFetching ? (
                        <Pending>{t("检测中…")}</Pending>
                      ) : result?.median != null ? (
                        <span title={result.description}>
                          <LatencyBadge result={result} running={false} />
                        </span>
                      ) : (
                        <span
                          className="text-xs text-muted-foreground"
                          title={result?.description}
                        >
                          {result?.status === "restricted"
                            ? t("检测受限")
                            : t("未确认")}
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
        <p className="small muted mt-2">
          {t(
            "检测的是站点资源响应，不等于登录或对话可用；跨站限制和超时不会判为“未连通”。",
          )}
        </p>
        {query.error && (
          <p className="small text-destructive">
            {t("网络检测失败，请重试。")}
          </p>
        )}
        {children}
      </CardContent>
    </Card>
  );
}

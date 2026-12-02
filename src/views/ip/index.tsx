import { useMemo } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { LookupForm } from "@/components/lookup-form";
import { IpText, ErrorNotice, Pending } from "@/components/toolkit";
import { Button } from "@/components/ui/button";
import { useLookupHistory } from "@/hooks/use-lookup-history";
import { t } from "@/i18n";
import { useQuery } from "@tanstack/react-query";
import { Database, Search, Trash2, X } from "lucide-react";
import { fetchIpOsint, lookupIp } from "./api";
import {
  adaptOsintFallback,
  mergeCoffeeWithOsint,
  type CoffeeLookup,
} from "./coffee";
import { IpDetails } from "./details";
import "./ip-page.css";

export default function IpPage() {
  const { ip = "" } = useParams();
  const navigate = useNavigate();
  const history = useLookupHistory<CoffeeLookup>("ip-tools:coffee-history:v1");
  const cached = history.find(ip);
  const query = useQuery({
    queryKey: ["lookup-ip-coffee", ip],
    enabled: !!ip,
    initialData: cached?.data,
    initialDataUpdatedAt: cached?.savedAt,
    staleTime: 300_000,
    retry: false,
    queryFn: async ({ signal }) => {
      const result = await lookupIp(ip, signal);
      history.save(ip, result);
      return result;
    },
  });
  const osintQuery = useQuery({
    queryKey: ["ip-osint", ip],
    enabled: !!ip,
    staleTime: 600_000,
    retry: false,
    queryFn: ({ signal }) => fetchIpOsint(ip, signal),
  });
  const mergedData = useMemo(() => {
    if (query.data) return mergeCoffeeWithOsint(query.data, osintQuery.data);
    if (query.isError && osintQuery.data?.geoSources?.length) {
      return adaptOsintFallback(osintQuery.data);
    }
    return undefined;
  }, [query.data, query.isError, osintQuery.data]);

  const historyValues = history.entries.length
    ? history.entries.map((entry) => entry.query)
    : ["1.1.1.1", "8.8.8.8", "223.5.5.5", "2400:3200::1"];
  const submit = (value: string) => {
    if (value === ip) {
      void query.refetch();
      void osintQuery.refetch();
    } else {
      navigate(`/network/ip/${encodeURIComponent(value)}`);
    }
  };
  return (
    <div className="lookup-page ip-detail-page">
      <section className="ip-query-console" aria-labelledby="ip-query-title">
        <div className="ip-query-heading">
          <span className="ip-query-icon" aria-hidden="true">
            <Search />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 id="ip-query-title">{t("IP 信息查询")}</h1>
              <span className="ip-db-pill">
                <Database size={11} aria-hidden="true" />
                {t("多源实时 + GitHub 开源情报库")}
              </span>
            </div>
            <p>{t("聚合 Net.Coffee、RIPE BGP、RDAP 与 6 大 GitHub 每日更新开源 IP 库")}</p>
          </div>
        </div>
        <LookupForm
          grouped
          value={ip}
          placeholder={t("输入 IPv4 或 IPv6 地址，例如 1.1.1.1 / 2400:3200::1")}
          busy={query.isFetching}
          label={t("查询 IP")}
          onSubmit={submit}
        />
        <div className="ip-history">
          <div className="ip-history-heading">
            <span>
              {history.entries.length ? t("最近查询") : t("推荐查询")}
            </span>
            {!!history.entries.length && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="ip-history-clear"
                onClick={history.clear}
              >
                <Trash2 aria-hidden="true" />
                {t("清空记录")}
              </Button>
            )}
          </div>
          <div className="ip-history-list">
            {historyValues.slice(0, 6).map((value) => (
              <span className="ip-history-chip" key={value}>
                <button type="button" onClick={() => submit(value)}>
                  <IpText ip={value} link={false} />
                </button>
                {!!history.entries.length && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="ip-history-remove"
                    aria-label={t("删除 {0} 的查询记录", [value])}
                    title={t("删除查询记录")}
                    onClick={() => history.remove(value)}
                  >
                    <X aria-hidden="true" />
                  </Button>
                )}
              </span>
            ))}
          </div>
        </div>
      </section>
      {!mergedData && <ErrorNotice error={query.error} />}
      {(query.isFetching || (osintQuery.isFetching && !mergedData)) && (
        <p className="status-line" role="status">
          <Pending>{t("正在同步多源 IP 数据库与路由情报…")}</Pending>
        </p>
      )}
      {mergedData && <IpDetails key={mergedData.coffee.ip} data={mergedData} />}
    </div>
  );
}

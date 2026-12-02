import { ToolCard } from "@/components/toolkit";
import { t } from "@/i18n";
import {
  CheckCircle2,
  Database,
  ExternalLink,
  HelpCircle,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type { IpOsintPayload } from "./coffee";

export function IpOsintPanel({ osint }: { osint: IpOsintPayload }) {
  const { githubDatabases, consensus } = osint;
  if (!githubDatabases?.length) return null;

  const summaryTags: { label: string; tone: "good" | "bad" | "info" }[] = [];
  if (consensus.cnOperator) {
    summaryTags.push({ label: consensus.cnOperator, tone: "info" });
  }
  if (consensus.infraTag) {
    summaryTags.push({ label: consensus.infraTag, tone: "info" });
  }
  if (consensus.isThreat) {
    summaryTags.push({ label: t("开源威胁库告警"), tone: "bad" });
  } else {
    summaryTags.push({ label: t("开源黑名单未命中"), tone: "good" });
  }
  if (consensus.isTor) {
    summaryTags.push({ label: "Tor Exit", tone: "bad" });
  }
  if (consensus.isVpn) {
    summaryTags.push({ label: t("命中 VPN 段"), tone: "bad" });
  }
  if (consensus.isDatacenter) {
    summaryTags.push({ label: t("命中云机房段"), tone: "info" });
  }

  return (
    <ToolCard
      title={
        <span className="flex w-full flex-wrap items-center justify-between gap-2">
          <span>{t("GitHub 开源情报库 · 多源交叉核验")}</span>
          <span className="osint-source-pill">
            <Database size={12} aria-hidden="true" />
            {t("已聚合 {0} 个实时库", [consensus.sourcesCount])}
          </span>
        </span>
      }
    >
      <div className="osint-consensus-bar">
        <div className="osint-consensus-tags">
          {summaryTags.map((tag) => (
            <span
              key={tag.label}
              className="osint-tag"
              data-tone={tag.tone}
            >
              {tag.tone === "bad" ? (
                <ShieldAlert size={12} aria-hidden="true" />
              ) : (
                <ShieldCheck size={12} aria-hidden="true" />
              )}
              {tag.label}
            </span>
          ))}
        </div>
        {consensus.riskScore !== null && (
          <div className="osint-risk-meter">
            <span>{t("OpenAPI 风险指数")}</span>
            <strong
              data-high={consensus.riskScore >= 50 || undefined}
              data-mid={
                (consensus.riskScore >= 20 && consensus.riskScore < 50) ||
                undefined
              }
            >
              {consensus.riskScore}
              <small>/100</small>
            </strong>
          </div>
        )}
      </div>

      <div className="osint-db-grid">
        {githubDatabases.map((db) => {
          const isRiskCategory =
            db.category === "threat" || db.category === "privacy";
          const state =
            db.matched === null
              ? "unknown"
              : db.matched
                ? isRiskCategory
                  ? "alert"
                  : "matched"
                : "clean";
          const stateLabel =
            db.matched === null
              ? t("未覆盖")
              : db.matched
                ? isRiskCategory
                  ? t("命中告警")
                  : t("已识别")
                : t("未命中");

          return (
            <article
              key={db.id}
              className="osint-db-card"
              data-state={state}
            >
              <div className="osint-db-head">
                <a
                  href={db.repo}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="osint-db-title"
                >
                  <span>{t(db.name)}</span>
                  <ExternalLink size={11} aria-hidden="true" />
                </a>
                <span className="osint-db-badge" data-state={state}>
                  {state === "alert" ? (
                    <ShieldAlert size={11} aria-hidden="true" />
                  ) : state === "unknown" ? (
                    <HelpCircle size={11} aria-hidden="true" />
                  ) : (
                    <CheckCircle2 size={11} aria-hidden="true" />
                  )}
                  {stateLabel}
                </span>
              </div>
              <p className="osint-db-detail">{db.detail ?? "—"}</p>
              <div className="osint-db-foot">
                <span className="osint-db-repo">
                  {db.repo.replace(/^https?:\/\/(www\.)?/, "")}
                </span>
                {db.updatedCycle && (
                  <span className="osint-db-cycle">{t(db.updatedCycle)}</span>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </ToolCard>
  );
}

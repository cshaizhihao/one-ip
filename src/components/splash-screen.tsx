import { useEffect, useState } from "react";
import { t } from "@/i18n";

const SPLASH_SESSION_KEY = "ou-ping:splash-seen:v2";

function isSplashAlreadySeen(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return sessionStorage.getItem(SPLASH_SESSION_KEY) === "1";
  } catch {
    return false;
  }
}

export function SplashScreen({ onFinish }: { onFinish?: () => void }) {
  const [phase, setPhase] = useState<"enter" | "exit" | "gone">(() =>
    isSplashAlreadySeen() ? "gone" : "enter",
  );

  const dismiss = () => {
    try {
      sessionStorage.setItem(SPLASH_SESSION_KEY, "1");
    } catch {
      /* ignore storage errors */
    }
    setPhase((prev) => (prev === "gone" ? "gone" : "exit"));
  };

  useEffect(() => {
    if (phase === "gone") {
      onFinish?.();
      return;
    }
    if (phase === "exit") {
      const doneTimer = window.setTimeout(() => {
        setPhase("gone");
      }, 280);
      return () => window.clearTimeout(doneTimer);
    }
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const holdMs = reduced ? 320 : 880;
    const exitTimer = window.setTimeout(() => {
      try {
        sessionStorage.setItem(SPLASH_SESSION_KEY, "1");
      } catch {
        /* ignore */
      }
      setPhase("exit");
    }, holdMs);
    return () => window.clearTimeout(exitTimer);
  }, [phase, onFinish]);

  if (phase === "gone") return null;

  return (
    <div
      className="ou-splash"
      data-phase={phase}
      onClick={dismiss}
      role="status"
      aria-live="polite"
      aria-label={t("正在启动 OU PING 欧记分流检测")}
    >
      <div className="ou-splash-backdrop" aria-hidden="true">
        <span className="ou-splash-aurora ou-splash-aurora-a" />
        <span className="ou-splash-aurora ou-splash-aurora-b" />
        <span className="ou-splash-grid" />
      </div>

      <button
        type="button"
        className="ou-splash-skip"
        onClick={(e) => {
          e.stopPropagation();
          dismiss();
        }}
        aria-label={t("跳过开屏动画")}
      >
        {t("跳过")} ›
      </button>

      <div className="ou-splash-stage">
        <div className="ou-splash-radar" aria-hidden="true">
          <span className="ou-splash-ring ou-splash-ring-1" />
          <span className="ou-splash-ring ou-splash-ring-2" />
          <span className="ou-splash-ring ou-splash-ring-3" />
          <span className="ou-splash-sweep" />
          <div className="ou-splash-emblem">
            <img
              src="/ou-ping-logo.png"
              width="96"
              height="96"
              alt=""
              decoding="sync"
            />
          </div>
        </div>

        <div className="ou-splash-copy">
          <div className="ou-splash-badge">
            <span className="ou-splash-dot" aria-hidden="true" />
            <span>SEEKPING.COM · SIGNAL OBSERVATORY</span>
          </div>
          <h2 className="ou-splash-title">
            <span>OU PING</span>
            <em>·</em>
            <span>{t("欧记分流检测")}</span>
          </h2>
          <p className="ou-splash-subtitle">
            {t("瞬息洞察双栈分流路径 · 多源开源情报交叉核验")}
          </p>
        </div>

        <div className="ou-splash-progress" aria-hidden="true">
          <div className="ou-splash-progress-track">
            <span className="ou-splash-progress-bar" />
          </div>
          <div className="ou-splash-telemetry">
            <span>CF EDGE READY</span>
            <span>6× GITHUB OSINT DB</span>
            <span>DUAL-ROUTE PROBE</span>
          </div>
        </div>
      </div>
    </div>
  );
}

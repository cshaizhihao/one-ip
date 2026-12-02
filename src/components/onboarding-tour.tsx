import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import {
  ArrowLeft,
  ArrowRight,
  Compass,
  Database,
  EyeOff,
  Layers,
  Radar,
  Sparkles,
  X,
} from "lucide-react";
import { TOUR_FOREVER_KEY, TOUR_SESSION_KEY } from "./onboarding-state";

interface TourStep {
  id: string;
  selector?: string;
  badge: string;
  title: string;
  description: string;
  tip: string;
  icon: typeof Radar;
}

function getTourSteps(): TourStep[] {
  return [
    {
      id: "exit-stage",
      selector: '[data-tour="exit-stage"]',
      badge: t("核心功能 01"),
      title: t("双路出口实时对照雷达"),
      description: t(
        "同时从「国内节点」与「外部全球节点」探测你的真实出口 IP。一眼确认分流规则是否生效，并展示归属地、ASN 与 IP 纯净信誉分。",
      ),
      tip: t("点击任一出口卡片即可进入该 IP 的完整深度画像与路由拓扑。"),
      icon: Radar,
    },
    {
      id: "quick-ip-search",
      selector: '[data-tour="quick-ip-search"]',
      badge: t("核心功能 02"),
      title: t("一键多源查询 & GitHub 开源情报库"),
      description: t(
        "在首页或顶栏直接输入任意 IPv4 / IPv6 地址（快捷键 /），并发比对 Net.Coffee、DB-IP、IP9 高精度库以及 X4BNet、IPsum、中国运营商 BGP 等 6 大每日更新开源库。",
      ),
      tip: t("支持快速识别家宽/机房、VPN/Tor 节点、30+ 威胁黑名单与三大运营商网段。"),
      icon: Database,
    },
    {
      id: "split-matrix",
      selector: '[data-tour="split-matrix"]',
      badge: t("核心功能 03"),
      title: t("30+ 国内外主流站点真实分流透视"),
      description: t(
        "自动按真实出口 IP 聚合 ChatGPT、Claude、NodeSeek、Telegram、字节跳动、网易等站点的访问路径，哪条规则漏分流、哪个站点被阻断一目了然。",
      ),
      tip: t("点击任意出口行即可筛选走该节点的所有网站明细。"),
      icon: Layers,
    },
    {
      id: "ai-browser-suite",
      selector: '[data-tour="ai-browser-suite"]',
      badge: t("核心功能 04"),
      title: t("AI 环境风控评估与浏览器指纹"),
      description: t(
        "内置 Claude 中国区环境信号自检、ChatGPT 解锁探测、WebRTC 真实 IP 泄漏、DNS 出口与 TLS 指纹一致性诊断。",
      ),
      tip: t("排查账号风控或代理伪装度不够时，建议优先运行「环境一致性」检测。"),
      icon: Sparkles,
    },
    {
      id: "privacy-and-nav",
      selector: '[data-tour="nav-utilities"]',
      badge: t("贴心细节 05"),
      title: t("一键隐私打码 · 全站工具随时切换"),
      description: t(
        "点击眼睛图标即可将全站所有敏感 IP 打码隐藏，方便截图发帖交流；顶栏小指南针按钮可随时重新唤起本向导。",
      ),
      tip: t("你可选择「本次关闭」或「永久不再提示」，完全按你的习惯来！"),
      icon: EyeOff,
    },
  ];
}

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

function OnboardingTourDialog({
  onOpenChange,
}: {
  onOpenChange: (next: boolean) => void;
}) {
  const [stepIndex, setStepIndex] = useState(0);
  const [rect, setRect] = useState<SpotlightRect | null>(null);
  const { pathname } = useLocation();
  const initialPathRef = useRef(pathname);
  const userSteppedRef = useRef(false);
  const steps = getTourSteps();
  const current = steps[stepIndex] ?? steps[0];
  const selector = current.selector;

  const closeForSession = useCallback(() => {
    try {
      sessionStorage.setItem(TOUR_SESSION_KEY, "1");
    } catch {
      /* ignore */
    }
    onOpenChange(false);
  }, [onOpenChange]);

  const closeForever = useCallback(() => {
    try {
      localStorage.setItem(TOUR_FOREVER_KEY, "1");
      sessionStorage.setItem(TOUR_SESSION_KEY, "1");
    } catch {
      /* ignore */
    }
    onOpenChange(false);
  }, [onOpenChange]);

  // If the user clicks any navigation link/tab while the non-blocking guide is open,
  // let the navigation succeed freely and quietly dismiss the guide for this session.
  useEffect(() => {
    if (pathname !== initialPathRef.current) {
      closeForSession();
    }
  }, [pathname, closeForSession]);

  useLayoutEffect(() => {
    const computeRect = () => {
      if (!selector) {
        setRect(null);
        return;
      }
      const target = document.querySelector<HTMLElement>(selector);
      if (!target) {
        setRect(null);
        return;
      }
      const r = target.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) {
        setRect(null);
        return;
      }
      const pad = 6;
      const left = Math.max(8, r.left - pad);
      const right = Math.min(window.innerWidth - 8, r.right + pad);
      const top = Math.max(8, r.top - pad);
      const bottom = Math.min(window.innerHeight - 8, r.bottom + pad);
      if (right <= left || bottom <= top) {
        setRect(null);
        return;
      }
      setRect({
        top,
        left,
        width: right - left,
        height: bottom - top,
      });
    };

    if (userSteppedRef.current && selector) {
      const target = document.querySelector<HTMLElement>(selector);
      if (target) {
        const box = target.getBoundingClientRect();
        const navOffset = 98;
        const outOfView =
          box.top < navOffset || box.top > window.innerHeight - 180;
        if (outOfView) {
          const nextTop = Math.max(0, window.scrollY + box.top - navOffset);
          window.scrollTo({
            top: nextTop,
            left: 0,
            behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
              .matches
              ? "instant"
              : "smooth",
          });
        }
      }
    }

    const timer = window.setTimeout(computeRect, 220);
    computeRect();
    window.addEventListener("resize", computeRect);
    window.addEventListener("scroll", computeRect, { passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("resize", computeRect);
      window.removeEventListener("scroll", computeRect);
    };
  }, [stepIndex, selector]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeForSession();
      else if (e.key === "ArrowRight" && stepIndex < steps.length - 1) {
        userSteppedRef.current = true;
        setStepIndex((i) => i + 1);
      } else if (e.key === "ArrowLeft" && stepIndex > 0) {
        userSteppedRef.current = true;
        setStepIndex((i) => i - 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [stepIndex, steps.length, closeForSession]);

  const Icon = current.icon;
  const isLast = stepIndex === steps.length - 1;

  return (
    <div
      className="ou-tour-root"
      role="region"
      aria-labelledby="ou-tour-title"
    >
      {rect && (
        <div
          className="ou-tour-spotlight"
          aria-hidden="true"
          style={{
            top: `${rect.top}px`,
            left: `${rect.left}px`,
            width: `${rect.width}px`,
            height: `${rect.height}px`,
          }}
        />
      )}

      <section className="ou-tour-card">
        <div className="ou-tour-header">
          <div className="ou-tour-mascot">
            <img src="/ou-ping-logo.png" width="40" height="40" alt="" />
          </div>
          <div className="ou-tour-meta">
            <span className="ou-tour-badge">
              <Icon size={12} aria-hidden="true" />
              {current.badge}
            </span>
            <span className="ou-tour-counter">
              {stepIndex + 1} / {steps.length}
            </span>
          </div>
          <button
            type="button"
            className="ou-tour-close"
            onClick={closeForSession}
            aria-label={t("本次关闭引导")}
            title={t("本次关闭")}
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        <div className="ou-tour-body" key={current.id}>
          <h3 id="ou-tour-title">{current.title}</h3>
          <p>{current.description}</p>
          <div className="ou-tour-tip">
            <span>TIP</span>
            <p>{current.tip}</p>
          </div>
        </div>

        <div className="ou-tour-dots" role="tablist" aria-label={t("引导步骤")}>
          {steps.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={idx === stepIndex}
              aria-label={`${idx + 1}. ${s.title}`}
              className="ou-tour-dot"
              data-active={idx === stepIndex || undefined}
              onClick={() => {
                userSteppedRef.current = true;
                setStepIndex(idx);
              }}
            />
          ))}
        </div>

        <div className="ou-tour-footer">
          <div className="ou-tour-dismiss-group">
            <button
              type="button"
              className="ou-tour-link-btn"
              onClick={closeForSession}
            >
              {t("本次关闭")}
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              className="ou-tour-link-btn ou-tour-link-forever"
              onClick={closeForever}
            >
              {t("永久不再提示")}
            </button>
          </div>

          <div className="ou-tour-nav-btns">
            {stepIndex > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1 px-2.5 text-xs"
                onClick={() => {
                  userSteppedRef.current = true;
                  setStepIndex((i) => Math.max(0, i - 1));
                }}
              >
                <ArrowLeft size={13} aria-hidden="true" />
                {t("上一步")}
              </Button>
            )}
            {!isLast ? (
              <Button
                type="button"
                size="sm"
                className="h-8 gap-1 px-3.5 text-xs font-semibold"
                onClick={() => {
                  userSteppedRef.current = true;
                  setStepIndex((i) => Math.min(steps.length - 1, i + 1));
                }}
              >
                {t("下一步")}
                <ArrowRight size={13} aria-hidden="true" />
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                className="h-8 gap-1 px-3.5 text-xs font-semibold"
                onClick={closeForever}
              >
                {t("开始体验（不再自动弹出）")}
              </Button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

export function OnboardingTour({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
}) {
  if (!open) return null;
  return <OnboardingTourDialog onOpenChange={onOpenChange} />;
}

export function TourTriggerButton({
  onClick,
  compact = false,
}: {
  onClick: () => void;
  compact?: boolean;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={
        compact
          ? "size-8 rounded-full text-muted-foreground hover:text-primary"
          : "size-9 shrink-0 rounded-lg text-muted-foreground hover:text-primary"
      }
      onClick={onClick}
      aria-label={t("打开功能新手引导")}
      title={t("功能新手引导")}
    >
      <Compass className="size-4" aria-hidden="true" />
    </Button>
  );
}

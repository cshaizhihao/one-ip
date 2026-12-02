import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { ArrowUpRight, Search, Sparkles } from "lucide-react";

const QUICK_PRESETS = [
  { ip: "1.1.1.1", tag: "Cloudflare" },
  { ip: "8.8.8.8", tag: "Google" },
  { ip: "223.5.5.5", tag: "AliDNS" },
  { ip: "2400:3200::1", tag: "IPv6" },
];

export function HomeQuickSearch() {
  const [value, setValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === "/" &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey
      ) {
        const active = document.activeElement;
        if (
          active instanceof HTMLInputElement ||
          active instanceof HTMLTextAreaElement ||
          (active instanceof HTMLElement && active.isContentEditable)
        ) {
          return;
        }
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const goLookup = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      navigate("/network/ip");
      return;
    }
    navigate(`/network/ip/${encodeURIComponent(trimmed)}`);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    goLookup(value);
  };

  return (
    <div className="home-quick-search" data-tour="quick-ip-search">
      <form className="home-quick-form" onSubmit={handleSubmit}>
        <span className="home-quick-icon" aria-hidden="true">
          <Search size={16} />
        </span>
        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={t("输入任意 IPv4 / IPv6 即刻穿透查询归属、ASN 与开源风险库…")}
          aria-label={t("快捷 IP 查询")}
          className="home-quick-input"
          autoComplete="off"
          spellCheck={false}
        />
        <kbd className="home-quick-kbd" aria-hidden="true">
          /
        </kbd>
        <Button type="submit" size="sm" className="home-quick-submit">
          <Sparkles size={13} aria-hidden="true" />
          <span>{t("深度查询")}</span>
        </Button>
      </form>
      <div className="home-quick-presets" aria-label={t("推荐查询")}>
        <span className="home-quick-presets-label">{t("快速示例")}</span>
        {QUICK_PRESETS.map((preset) => (
          <button
            key={preset.ip}
            type="button"
            className="home-preset-pill"
            onClick={() => goLookup(preset.ip)}
          >
            <code>{preset.ip}</code>
            <small>{preset.tag}</small>
            <ArrowUpRight size={11} aria-hidden="true" />
          </button>
        ))}
      </div>
    </div>
  );
}

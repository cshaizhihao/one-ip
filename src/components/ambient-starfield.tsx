import type { CSSProperties } from "react";

type StarStyle = CSSProperties & {
  "--star-x": string;
  "--star-y": string;
  "--star-size": string;
  "--star-delay": string;
  "--star-duration": string;
};

const stars = Array.from({ length: 32 }, (_, index): StarStyle => ({
  "--star-x": `${(index * 37 + 7) % 97}%`,
  "--star-y": `${(index * 53 + 11) % 101}%`,
  "--star-size": `${index % 6 === 0 ? 2.5 : index % 3 === 0 ? 1.8 : 1.2}px`,
  "--star-delay": `${-(index % 13) * 1.6}s`,
  "--star-duration": `${22 + (index % 6) * 4}s`,
}));

export function AmbientStarfield() {
  return (
    <div className="ambient-atmosphere" aria-hidden="true">
      <div className="ambient-aurora ambient-aurora-emerald" />
      <div className="ambient-aurora ambient-aurora-cyan" />
      <div className="ambient-grid-mesh" />
      <div className="ambient-starfield">
        {stars.map((style, index) => (
          <span key={index} style={style} />
        ))}
      </div>
    </div>
  );
}

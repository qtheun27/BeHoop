// Anneau de stat : le chiffre au centre, un arc rempli selon `fill` (0 à 1) et coloré selon le niveau (vert / bleu / orange).
import { LEVEL_COLOR, type Level } from '../club/thresholds';

export function Ring({ value, fill, level, label, sub, size = 68 }: { value: string; fill: number; level?: Level; label: string; sub?: string; size?: number }) {
  const r = size / 2 - 6, c = 2 * Math.PI * r, f = Math.max(0, Math.min(1, fill)), m = size / 2;
  return (
    <div className="ring">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${label} : ${value}${sub ? ` (${sub})` : ''}`}>
        <circle cx={m} cy={m} r={r} fill="none" stroke="var(--fill, rgba(0,0,0,.08))" strokeWidth="7" />
        {f > 0 && <circle cx={m} cy={m} r={r} fill="none" stroke={level ? LEVEL_COLOR[level] : LEVEL_COLOR.ok} strokeWidth="7" strokeLinecap="round"
          strokeDasharray={`${(f * c).toFixed(1)} ${c.toFixed(1)}`} transform={`rotate(-90 ${m} ${m})`} />}
        <text x={m} y={m + 5} textAnchor="middle" fontSize={value.length > 4 ? 13 : 15} fontWeight="700" fill="currentColor">{value}</text>
      </svg>
      <b>{label}</b>{sub && <small>{sub}</small>}
    </div>
  );
}

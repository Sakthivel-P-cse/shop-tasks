const crest = "M0 14Q150 -4 300 14T600 14T900 14T1200 14V24H0Z";

/** Water filling a panel up to `level` (0 to 1), with rising bubbles. Decoration for a number shown in text. */
export function Water({ level }: { level: number }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div
        className="fill-up absolute inset-x-0 bottom-0 bg-linear-to-b from-sky-400/45 to-blue-600/55"
        style={{ height: `${18 + level * 62}%` }}
      >
        {["fill-sky-400/45", "fill-cyan-300/25"].map((tone) => (
          <svg key={tone} viewBox="0 0 1200 24" preserveAspectRatio="none" className={`wave ${tone}`}>
            <path d={crest} />
          </svg>
        ))}
      </div>
      {[8, 22, 41, 63, 78, 91].map((left, i) => (
        <span
          key={left}
          className="bubble"
          style={{ left: `${left}%`, width: 12 + (i % 3) * 9, height: 12 + (i % 3) * 9, animationDelay: `${i * 1.4}s` }}
        />
      ))}
    </div>
  );
}

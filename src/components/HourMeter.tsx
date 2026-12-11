import { useEffect, useState } from 'react';

interface HourMeterProps {
  /** Puntaje de 0 a 100 */
  value: number;
  /** Texto accesible, por ejemplo "82 de 100" */
  label: string;
}

const DIGIT_HEIGHT_REM = 4.5;
const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

/**
 * Puntaje como horómetro mecánico: tres ruedas de dígitos que giran hasta el valor.
 * Respeta prefers-reduced-motion (index.css reduce la transición a casi cero).
 */
export default function HourMeter({ value, label }: HourMeterProps) {
  const clamped = Math.round(Math.min(Math.max(value, 0), 100));
  const [shown, setShown] = useState(0);

  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(clamped));
    return () => cancelAnimationFrame(id);
  }, [clamped]);

  const padded = String(shown).padStart(3, '0').split('').map(Number);

  return (
    <div role="img" aria-label={label} className="inline-flex items-stretch gap-1 rounded-xl bg-amber-400 p-1.5 shadow-inner">
      {padded.map((digit, index) => (
        <div
          key={index}
          className="relative overflow-hidden rounded-md bg-slate-900"
          style={{ width: '3.1rem', height: `${DIGIT_HEIGHT_REM}rem` }}
          aria-hidden="true"
        >
          <div
            className="transition-transform duration-1000 ease-out"
            style={{ transform: `translateY(-${digit * DIGIT_HEIGHT_REM}rem)` }}
          >
            {DIGITS.map((d) => (
              <div
                key={d}
                className="flex items-center justify-center font-mono font-bold text-slate-50"
                style={{ height: `${DIGIT_HEIGHT_REM}rem`, fontSize: '2.75rem', lineHeight: 1 }}
              >
                {d}
              </div>
            ))}
          </div>
          <div className="pointer-events-none absolute inset-x-0 top-0 h-1/3 bg-gradient-to-b from-black/40 to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/40 to-transparent" />
        </div>
      ))}
    </div>
  );
}

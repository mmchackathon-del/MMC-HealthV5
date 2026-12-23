import type { CSSProperties } from 'react';
import type { LanguageCode } from '../../utils/storage';

export const BRAND_LOGO_SRC =
  '/assets/aistudio/Stylised_Red_Anatomical_Heart_Emblem_a149b256.png';

export interface SwasthyaSetuMarkProps {
  size?: number;
  desktopSize?: number;
  surface?: 'auto' | 'light' | 'dark';
  animate?: boolean;
  className?: string;
}

export function SwasthyaSetuMark({
  size = 40,
  desktopSize,
  surface = 'auto',
  animate = true,
  className = '',
}: SwasthyaSetuMarkProps) {
  const plateClass =
    surface === 'dark' ? 'rounded-xl bg-white p-1 shadow-[var(--cc-shadow-sm)]' : '';

  const boxStyle = {
    '--cc-mark-size': `${size}px`,
    '--cc-mark-size-sm': `${desktopSize ?? size}px`,
  } as CSSProperties;

  return (
    <span
      style={boxStyle}
      aria-hidden="true"
      className={`cc-mark-box inline-flex shrink-0 items-center justify-center select-none ${plateClass} ${className}`}
    >
      <img
        src={BRAND_LOGO_SRC}
        alt=""
        width={1312}
        height={1199}
        draggable={false}
        decoding="async"
        className={`h-full w-full object-contain ${animate ? 'cc-heartbeat' : ''}`}
      />
    </span>
  );
}

const ECG_WAVE_PATH =
  'M 0 18 L 30 18 Q 33.5 15.5 37 18 L 42 18 L 45 20.5 L 50 5 L 55 27.5 L 59.5 18 L 66 18 Q 71 14.5 76 18 L 112 18';

export function SwasthyaSetuEcgLine({ className = 'inline-flex' }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`h-8 w-14 shrink-0 items-center overflow-visible select-none md:w-16 xl:w-28 ${className}`}
    >
      <svg
        viewBox="0 0 112 32"
        preserveAspectRatio="none"
        className="h-full w-full overflow-visible"
        focusable="false"
      >
        <path
          d={ECG_WAVE_PATH}
          pathLength={100}
          fill="none"
          stroke="var(--cc-brand)"
          strokeWidth="1.85"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          className="cc-ecg-wave"
        />
      </svg>
    </span>
  );
}

export interface SwasthyaSetuLogoProps {
  variant?: 'horizontal' | 'compact' | 'sidebar';
  surface?: 'auto' | 'light' | 'dark';
  language?: LanguageCode;
  showTagline?: boolean;
  showBilingual?: boolean;
  showEcg?: boolean;
  animate?: boolean;
  className?: string;
}

export function SwasthyaSetuLogo({
  variant = 'horizontal',
  surface = 'auto',
  language = 'en',
  showTagline = false,
  showBilingual = false,
  showEcg = false,
  animate = true,
  className = '',
}: SwasthyaSetuLogoProps) {
  const titleColor =
    surface === 'dark'
      ? 'text-[#F8F4F5]'
      : surface === 'light'
        ? 'text-[#18181B]'
        : 'text-ink';

  const mutedColor =
    surface === 'dark'
      ? 'text-[#C8BCC0]'
      : surface === 'light'
        ? 'text-[#595358]'
        : 'text-ink-muted';

  const brandName = language === 'ne' ? 'स्वास्थ्य सेतु' : 'SwasthyaSetu';
  const secondaryScript = language === 'ne' ? 'SwasthyaSetu' : 'स्वास्थ्य सेतु';
  const tagline =
    language === 'ne' ? 'स्वास्थ्य सेवासँग जोड्ने सेतु' : 'Connecting You to Better Healthcare';

  if (variant === 'compact') {
    return (
      <SwasthyaSetuMark
        size={38}
        surface={surface}
        animate={animate}
        className={className}
      />
    );
  }

  if (variant === 'sidebar') {
    return (
      <div className={`flex items-center gap-3.5 ${className}`}>
        <SwasthyaSetuMark size={46} desktopSize={48} surface={surface} animate={animate} />
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-1.5">
            <span className={`font-display text-base font-bold tracking-tight ${titleColor}`}>
              {brandName}
            </span>
            <span className={`text-xs font-medium ${mutedColor}`}>{secondaryScript}</span>
          </div>
          <p className={`truncate text-xs ${mutedColor}`}>{tagline}</p>
        </div>
      </div>
    );
  }

  return (
    <span className={`inline-flex items-center gap-3 whitespace-nowrap ${className}`}>
      <SwasthyaSetuMark
        size={showTagline ? 46 : 39}
        desktopSize={showTagline ? 48 : 40}
        surface={surface}
        animate={animate}
      />
      <span className="flex flex-col leading-none">
        <span className="flex items-baseline gap-2">
          <span className={`font-display text-lg font-bold tracking-tight ${titleColor}`}>
            {brandName}
          </span>
          {showBilingual ? (
            <span className={`text-xs font-medium ${mutedColor}`}>{secondaryScript}</span>
          ) : null}
        </span>
        {showTagline ? (
          <span className={`mt-1 text-xs font-normal ${mutedColor}`}>{tagline}</span>
        ) : null}
      </span>
      {showEcg ? <SwasthyaSetuEcgLine className="hidden md:inline-flex" /> : null}
    </span>
  );
}

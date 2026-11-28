import React from 'react';

interface CodexPlateProps {
  children: React.ReactNode;
  className?: string;
  reticle?: boolean;
  inset?: boolean;
}

export const CodexPlate: React.FC<CodexPlateProps> = ({
  children,
  className = '',
  reticle = false,
  inset = false,
}) => {
  return (
    <div
      className={`${inset ? 'cn-inset-plate' : 'cn-plate'} ${
        reticle ? 'cn-reticle' : ''
      } rounded-[2px] ${className}`}
    >
      {children}
    </div>
  );
};

interface EngravedDividerProps {
  className?: string;
}

export const EngravedDivider: React.FC<EngravedDividerProps> = ({ className = '' }) => (
  <div className={`flex items-center gap-2 ${className}`} aria-hidden="true">
    <div className="h-px flex-1 bg-gradient-to-r from-transparent via-[#d4a853]/35 to-[#d4a853]/55" />
    <span className="h-1.5 w-1.5 rotate-45 border border-[#edd08a]/80 bg-[#0b0a12]" />
    <div className="h-px flex-1 bg-gradient-to-l from-transparent via-[#d4a853]/35 to-[#d4a853]/55" />
  </div>
);

interface SectionIndexProps {
  indexNumeral: string;
  title: string;
  badge?: React.ReactNode;
  rightSlot?: React.ReactNode;
}

export const SectionIndex: React.FC<SectionIndexProps> = ({
  indexNumeral,
  title,
  badge,
  rightSlot,
}) => (
  <div className="flex items-center justify-between gap-2">
    <div className="flex items-center gap-2 min-w-0">
      <span className="font-mono-tech text-[10px] font-semibold tracking-widest text-[#d4a853]">
        {indexNumeral}.
      </span>
      <span className="font-display truncate text-[11px] font-semibold uppercase tracking-[0.11em] text-[#f2ebdc]">
        {title}
      </span>
      {badge}
    </div>
    {rightSlot}
  </div>
);

interface AstrolabeCrestProps {
  size?: number;
  spinning?: boolean;
  className?: string;
}

export const AstrolabeCrest: React.FC<AstrolabeCrestProps> = ({
  size = 36,
  spinning = false,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 48 48"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`${spinning ? 'animate-[spin_18s_linear_infinite]' : ''} ${className}`}
    aria-hidden="true"
  >
    <circle cx="24" cy="24" r="21" stroke="#d4a853" strokeOpacity="0.45" strokeWidth="1" />
    <circle
      cx="24"
      cy="24"
      r="16.5"
      stroke="#5cc8d7"
      strokeOpacity="0.5"
      strokeWidth="0.9"
      strokeDasharray="2.5 2.5"
    />
    <circle cx="24" cy="24" r="10.5" stroke="#edd08a" strokeOpacity="0.85" strokeWidth="1.1" />
    <path
      d="M24 2 L24 10 M24 38 L24 46 M2 24 L10 24 M38 24 L46 24"
      stroke="#edd08a"
      strokeWidth="1.2"
      strokeLinecap="square"
    />
    <polygon
      points="24,14 27,21 34,24 27,27 24,34 21,27 14,24 21,21"
      fill="rgba(212, 168, 83, 0.22)"
      stroke="#edd08a"
      strokeWidth="1.1"
    />
    <circle cx="24" cy="24" r="2.2" fill="#5cc8d7" />
  </svg>
);

interface WingSpineProps {
  side: 'left' | 'right';
  label: string;
  badge?: string | number;
  icon?: React.ReactNode;
  onClick: () => void;
  title?: string;
}

export const WingSpine: React.FC<WingSpineProps> = ({
  side,
  label,
  badge,
  icon,
  onClick,
  title,
}) => (
  <button
    type="button"
    onClick={onClick}
    title={title ?? `Open ${label}`}
    aria-label={title ?? `Open ${label}`}
    className={`group z-20 flex h-full w-8 shrink-0 flex-col items-center justify-between bg-[#08070d]/96 py-3 transition hover:bg-[#12101c] ${
      side === 'left'
        ? 'border-r border-[#d4a853]/25'
        : 'border-l border-[#d4a853]/25'
    }`}
  >
    <span className="flex flex-col items-center gap-2 text-[#d4a853] transition group-hover:text-[#edd08a]">
      {icon}
    </span>
    <span
      className="font-display select-none whitespace-nowrap text-[10px] font-semibold uppercase tracking-[0.22em] text-[#847a68] transition group-hover:text-[#edd08a]"
      style={{ writingMode: 'vertical-rl', transform: side === 'left' ? 'rotate(180deg)' : undefined }}
    >
      {label}
    </span>
    <span className="font-mono-tech text-[9px] font-semibold text-[#d4a853]">
      {badge !== undefined ? badge : '◆'}
    </span>
  </button>
);

export interface InstrumentTabOption<T extends string> {
  id: T;
  label: string;
  icon?: React.ReactNode;
  badge?: string | number;
}

interface InstrumentTabsProps<T extends string> {
  options: InstrumentTabOption<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: 'sm' | 'md';
  className?: string;
}

export function InstrumentTabs<T extends string>({
  options,
  value,
  onChange,
  size = 'md',
  className = '',
}: InstrumentTabsProps<T>) {
  return (
    <div
      className={`inline-flex items-stretch border border-[#d4a853]/25 bg-[#0b0a12] p-0.5 ${className}`}
    >
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={`flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[2px] border transition ${
              size === 'sm' ? 'px-2 py-1 text-[10px]' : 'px-3 py-1.5 text-[11px]'
            } ${
              active
                ? 'border-[#edd08a]/55 bg-[#d4a853]/16 text-[#edd08a]'
                : 'border-transparent text-[#847a68] hover:bg-[#12101c] hover:text-[#f2ebdc]'
            }`}
          >
            {opt.icon}
            <span className="font-display font-semibold tracking-[0.08em] uppercase">
              {opt.label}
            </span>
            {opt.badge !== undefined && (
              <span
                className={`font-mono-tech px-1 py-0.2 text-[9px] ${
                  active
                    ? 'bg-[#edd08a]/20 text-[#edd08a]'
                    : 'bg-[#12101c] text-[#847a68]'
                }`}
              >
                {opt.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

interface EmptyOmenProps {
  title: string;
  subtitle: string;
  action?: React.ReactNode;
}

export const EmptyOmen: React.FC<EmptyOmenProps> = ({ title, subtitle, action }) => (
  <div className="cn-inset-plate cn-reticle flex flex-col items-center justify-center px-4 py-6 text-center">
    <AstrolabeCrest size={30} className="opacity-75" />
    <div className="font-display mt-3 text-xs font-semibold uppercase tracking-[0.14em] text-[#edd08a]">
      {title}
    </div>
    <p className="font-editorial mt-1 max-w-[230px] text-xs italic leading-relaxed text-[#bfb49e]">
      {subtitle}
    </p>
    {action && <div className="mt-3">{action}</div>}
  </div>
);

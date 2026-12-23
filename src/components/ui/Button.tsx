import React from 'react';
import { PhoneCall } from 'lucide-react';
import { useApp } from '../../context/AppContext';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'outline'
  | 'ghost'
  | 'surface'
  | 'glass'
  | 'emergency';
export type ButtonSize = 'sm' | 'md' | 'lg';

const BASE_BUTTON_CLASSES =
  'inline-flex items-center justify-center gap-2 rounded-xl font-semibold leading-none whitespace-nowrap shrink-0 cursor-pointer cc-transition disabled:opacity-50 disabled:cursor-not-allowed';

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-brand text-white [&_svg]:text-white hover:bg-brand-hover border border-transparent shadow-[var(--cc-shadow-sm)] active:translate-y-px',
  secondary:
    'bg-teal text-white [&_svg]:text-white hover:bg-teal-hover border border-transparent shadow-[var(--cc-shadow-sm)] active:translate-y-px',
  outline:
    'bg-white text-black [&_svg]:text-black border border-border-strong hover:bg-surface-subtle hover:text-black shadow-[var(--cc-shadow-sm)] active:translate-y-px',
  ghost:
    'bg-transparent text-black [&_svg]:text-black border border-transparent hover:bg-surface-subtle hover:text-black',
  surface:
    'bg-white text-black [&_svg]:text-black border border-black/10 hover:bg-surface-subtle hover:text-black shadow-[var(--cc-shadow-sm)] active:translate-y-px',
  glass:
    'bg-white/15 text-white [&_svg]:text-white border border-white/35 hover:bg-white/25 hover:text-white focus-visible:outline-white active:translate-y-px',
  emergency:
    'bg-emergency text-white [&_svg]:text-white hover:bg-emergency-hover border border-transparent shadow-[var(--cc-shadow-sm)] active:translate-y-px',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-10 px-4 py-2 text-sm',
  md: 'min-h-11 px-5 py-2.5 text-sm',
  lg: 'min-h-12 px-6 py-3 text-base',
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`${BASE_BUTTON_CLASSES} ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...props}
    />
  );
}

export interface AppLinkProps extends Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  to: string;
  variant?: 'plain' | ButtonVariant;
  size?: ButtonSize;
}

export function AppLink({
  to,
  variant,
  size,
  className = '',
  onClick,
  children,
  ...props
}: AppLinkProps) {
  const { navigate } = useApp();

  const resolvedVariant: 'plain' | ButtonVariant =
    variant ?? (size ? 'outline' : 'plain');
  const resolvedSize: ButtonSize = size ?? 'md';

  const handleClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (
      event.defaultPrevented ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0 ||
      props.target === '_blank'
    ) {
      return;
    }
    event.preventDefault();
    navigate(to);
  };

  if (resolvedVariant === 'plain') {
    return (
      <a href={to} onClick={handleClick} className={`cc-transition ${className}`} {...props}>
        {children}
      </a>
    );
  }

  return (
    <a
      href={to}
      onClick={handleClick}
      className={`${BASE_BUTTON_CLASSES} ${VARIANT_CLASSES[resolvedVariant]} ${SIZE_CLASSES[resolvedSize]} ${className}`}
      {...props}
    >
      {children}
    </a>
  );
}

export interface Emergency102ButtonProps {
  to?: string;
  href?: string;
  label?: string;
  onCrimson?: boolean;
  size?: 'sm' | 'md';
  className?: string;
  ariaLabel?: string;
}

export function Emergency102Button({
  to = '/emergency',
  href,
  label = '102',
  onCrimson = false,
  size = 'md',
  className = '',
  ariaLabel,
}: Emergency102ButtonProps) {
  const sizeClass =
    size === 'sm' ? 'min-h-10 px-3.5 py-2 text-sm' : 'min-h-11 px-4 py-2.5 text-sm';

  const surfaceClass = onCrimson
    ? 'bg-[#DC2626] text-white [&_svg]:text-white border border-white/65 shadow-[0_3px_10px_rgba(0,0,0,0.2)] hover:bg-[#B91C1C] focus-visible:outline-white'
    : 'bg-emergency text-white [&_svg]:text-white border border-emergency-hover/25 shadow-[var(--cc-shadow-sm)] hover:bg-emergency-hover';

  const content = (
    <>
      <PhoneCall className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="font-bold tracking-tight tabular-nums leading-none">{label}</span>
    </>
  );

  const classes = `inline-flex items-center justify-center gap-2 rounded-xl font-bold whitespace-nowrap shrink-0 cc-transition active:translate-y-px ${sizeClass} ${surfaceClass} ${className}`;

  if (href) {
    return (
      <a href={href} aria-label={ariaLabel} className={classes}>
        {content}
      </a>
    );
  }

  return (
    <AppLink to={to} variant="plain" aria-label={ariaLabel} className={classes}>
      {content}
    </AppLink>
  );
}

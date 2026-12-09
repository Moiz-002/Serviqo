/**
 * Button — pill-shaped, bold, brand variants.
 *
 * variant: primary (green-800) | leaf (green-500) | secondary (outlined)
 *          | tertiary (text) | quiet (green-50) | danger
 *          legacy aliases: accent → leaf, outline/ghost → secondary
 * size:    xl (56px, default) | lg (48px) | md (40px) | sm (36px) | icon
 * href:    renders a Next.js Link instead of a <button>
 * icon:    a lucide icon component shown before the label
 */
import React from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';

const VARIANTS = {
  primary: 'bg-green-800 text-white hover:bg-green-700 active:bg-green-900 disabled:bg-neutral-200 disabled:text-neutral-500',
  leaf: 'bg-green-500 text-green-900 hover:bg-green-400 active:bg-green-600 disabled:bg-neutral-200 disabled:text-neutral-500',
  secondary: 'bg-white text-text border-2 border-neutral-300 hover:bg-neutral-50 active:bg-neutral-75 disabled:text-neutral-400',
  tertiary: 'bg-transparent text-text hover:bg-neutral-75 active:bg-neutral-100 disabled:text-neutral-400',
  quiet: 'bg-green-50 text-green-800 hover:bg-green-100',
  danger: 'bg-red-500 text-white hover:bg-red-600 disabled:bg-neutral-200 disabled:text-neutral-500',
};
VARIANTS.accent = VARIANTS.leaf;
VARIANTS.outline = VARIANTS.secondary;
VARIANTS.ghost = VARIANTS.secondary;

const SIZES = {
  xl: 'h-14 px-6 text-base',
  lg: 'h-12 px-6 text-base',
  md: 'h-10 px-5 text-sm',
  sm: 'h-9 px-4 text-sm',
  icon: 'h-12 w-12',
};

export const buttonClasses = ({ variant = 'primary', size = 'xl', full = false, className = '' } = {}) =>
  [
    'inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-bold transition-[color,background-color,border-color,box-shadow,transform] duration-150 ease-out active:scale-[0.97] disabled:cursor-not-allowed disabled:active:scale-100 motion-reduce:active:scale-100',
    VARIANTS[variant] || VARIANTS.primary,
    SIZES[size] || SIZES.xl,
    full ? 'w-full' : '',
    className,
  ].filter(Boolean).join(' ');

const Button = React.forwardRef(
  (
    {
      variant = 'primary',
      size = 'xl',
      href,
      icon: Icon,
      isLoading = false,
      loading,
      full = false,
      disabled = false,
      className = '',
      children,
      type = 'button',
      // legacy props, ignored
      aiGlow,
      gradient,
      ...props
    },
    ref
  ) => {
    const busy = isLoading || loading;
    const classes = buttonClasses({ variant, size, full, className });
    const content = (
      <>
        {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : Icon ? <Icon className="h-5 w-5" aria-hidden="true" /> : null}
        {children}
      </>
    );

    if (href) {
      return (
        <Link ref={ref} href={href} className={classes} {...props}>
          {content}
        </Link>
      );
    }
    return (
      <button ref={ref} type={type} className={classes} disabled={disabled || busy} aria-busy={busy || undefined} {...props}>
        {content}
      </button>
    );
  }
);

Button.displayName = 'Button';

export default Button;

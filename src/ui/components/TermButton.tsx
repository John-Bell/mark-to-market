import type { MouseEvent, ReactNode } from 'react';
import type { GlossaryTermId } from '../glossary';
import { InfoIcon } from './Icons';

interface TermButtonProps {
  readonly termId: GlossaryTermId;
  readonly onInspectTerm?: (termId: GlossaryTermId) => void;
  readonly children: ReactNode;
  readonly className?: string;
  readonly showIcon?: boolean;
  readonly variant?: 'underline' | 'pill';
  readonly ariaLabel?: string;
}

/**
 * Touch-friendly tap-to-define inline control for iPhone viewports (replaces desktop hover tooltips).
 * When `onInspectTerm` is omitted (e.g. isolated component renders), degrades cleanly to a plain span.
 */
export function TermButton({
  termId,
  onInspectTerm,
  children,
  className = '',
  showIcon = false,
  variant = 'underline',
  ariaLabel,
}: TermButtonProps) {
  if (!onInspectTerm) {
    return <span className={className}>{children}</span>;
  }

  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    onInspectTerm(termId);
  };

  const baseClass =
    variant === 'pill'
      ? 'inline-flex items-center gap-1 rounded-sm cursor-pointer active:opacity-80 transition-opacity duration-100 ease-out focus:outline-none focus-visible:ring-1 focus-visible:ring-primary'
      : 'inline-flex items-center gap-1 text-left border-b border-dotted border-on-surface-muted/70 hover:border-on-surface active:opacity-80 transition-colors duration-100 ease-out -my-1 py-1 focus:outline-none focus-visible:ring-1 focus-visible:ring-primary';

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label={ariaLabel}
      data-term-id={termId}
      className={`${baseClass} ${className}`}
    >
      <span>{children}</span>
      {showIcon && (
        <InfoIcon size={12} className="opacity-75 shrink-0" />
      )}
    </button>
  );
}

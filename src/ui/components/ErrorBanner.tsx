import { CloseIcon, WarningIcon } from './Icons';

interface ErrorBannerProps {
  readonly message: string | null;
  readonly onDismiss: () => void;
}

export function ErrorBanner({ message, onDismiss }: ErrorBannerProps) {
  if (!message) {
    return null;
  }

  return (
    <div
      role="alert"
      className="sticky top-0 z-50 w-full bg-danger-container border-b border-danger/50"
    >
      <div className="w-full max-w-[440px] mx-auto px-page-margin py-gutter-sm flex items-center justify-between gap-gutter-sm">
        <div className="flex items-start gap-gutter-sm min-w-0">
          <WarningIcon size={16} className="text-danger shrink-0 mt-0.5" />
          <p className="font-body text-body-sm text-on-danger-container break-words">
            {message}
          </p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss error"
          className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] -my-2 -mr-2 text-on-danger-container hover:text-on-background shrink-0"
        >
          <CloseIcon size={16} />
        </button>
      </div>
    </div>
  );
}

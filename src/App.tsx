export function App() {
  return (
    <main className="min-h-dvh bg-background text-on-background px-page-margin py-gutter-xl">
      <section className="mx-auto max-w-md rounded-md border border-outline bg-surface p-gutter-lg">
        <p className="font-mono text-mono-sm uppercase tracking-wider text-on-surface-muted">
          MARK TO MARKET · PHASE 3
        </p>
        <h1 className="mt-gutter-xs font-sans text-headline-lg font-bold text-on-surface">
          Mark to Market
        </h1>
        <p className="mt-gutter-sm font-body text-body-md text-on-surface-variant">
          Core prime brokerage ledger, scenario schema, and offline PWA shell initialized.
        </p>
        <div className="mt-gutter-lg flex flex-wrap gap-gutter-sm font-mono text-mono-sm">
          <span className="rounded-sm bg-long-container px-2 py-1 text-on-long-container">
            LONG
          </span>
          <span className="rounded-sm bg-short-container px-2 py-1 text-on-short-container">
            SHORT
          </span>
          <span className="rounded-sm bg-profit-container px-2 py-1 text-on-profit-container">
            PROFIT
          </span>
          <span className="rounded-sm bg-caution-container px-2 py-1 text-on-caution-container">
            CAUTION
          </span>
          <span className="rounded-sm bg-danger-container px-2 py-1 text-on-danger-container">
            DANGER
          </span>
        </div>
      </section>
    </main>
  );
}

import { BookIcon, DeskIcon, MarketIcon } from './Icons';

export type ActiveTab = 'book' | 'market' | 'desk';

interface BottomTabBarProps {
  readonly activeTab: ActiveTab;
  readonly onSelectTab: (tab: ActiveTab) => void;
}

const TABS: readonly {
  readonly id: ActiveTab;
  readonly label: string;
}[] = [
  { id: 'book', label: 'Book' },
  { id: 'market', label: 'Market' },
  { id: 'desk', label: 'Desk' },
];

export function BottomTabBar({ activeTab, onSelectTab }: BottomTabBarProps) {
  return (
    <nav
      aria-label="Primary navigation"
      className="fixed bottom-0 inset-x-0 z-30 w-full bg-surface border-t border-outline pb-safe-bottom"
    >
      <div
        role="tablist"
        className="w-full max-w-[440px] mx-auto grid grid-cols-3"
      >
        {TABS.map((tab) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`tab-${tab.id}`}
              aria-selected={isSelected}
              onClick={() => onSelectTab(tab.id)}
              className={`flex flex-col items-center justify-center gap-gutter-xs min-h-[56px] border-t-2 transition-colors duration-100 ease-out ${
                isSelected
                  ? 'text-on-surface border-t-primary'
                  : 'text-on-surface-variant hover:text-on-surface border-t-transparent'
              }`}
            >
              {tab.id === 'book' && <BookIcon size={20} />}
              {tab.id === 'market' && <MarketIcon size={20} />}
              {tab.id === 'desk' && <DeskIcon size={20} />}
              <span className="font-sans text-label-sm font-semibold">
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

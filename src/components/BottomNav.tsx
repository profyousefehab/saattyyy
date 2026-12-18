import { CalendarDays, ChartPie, House, type LucideIcon } from 'lucide-react';

export type MainTab = 'home' | 'log' | 'reports';

const TABS: { id: MainTab; label: string; icon: LucideIcon }[] = [
  { id: 'home', label: 'الرئيسية', icon: House },
  { id: 'log', label: 'سجل الشغل', icon: CalendarDays },
  { id: 'reports', label: 'التقارير', icon: ChartPie },
];

interface BottomNavProps {
  active: MainTab;
  onChange: (tab: MainTab) => void;
}

export function BottomNav({ active, onChange }: BottomNavProps) {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-md border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]">
      <ul className="grid grid-cols-3">
        {TABS.map(({ id, label, icon: Icon }) => {
          const isActive = id === active;
          return (
            <li key={id}>
              <button
                type="button"
                onClick={() => onChange(id)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex min-h-16 w-full flex-col items-center justify-center gap-1 text-xs font-medium transition-colors duration-300 ${
                  isActive ? 'text-primary-700' : 'text-ink-muted hover:text-ink-soft'
                }`}
              >
                <span
                  className={`flex items-center justify-center rounded-full px-4 py-1 transition-all duration-300 ${
                    isActive ? 'bg-primary-100 scale-105' : 'bg-transparent scale-100'
                  }`}
                >
                  <Icon size={22} strokeWidth={isActive ? 2 : 1.75} />
                </span>
                {label}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

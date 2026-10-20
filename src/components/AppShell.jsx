import { BarChart3, Map, Settings } from 'lucide-react';
import { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { useUnsavedChanges } from '@/lib/UnsavedChangesContext';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from './ui/alert-dialog';

const NAV_ITEMS = [
  { to: '/', label: '行程', icon: Map, end: true },
  { to: '/dashboard', label: '統計', icon: BarChart3 },
  { to: '/settings', label: '設定', icon: Settings },
];

function NavItem({ item, mobile = false, onNavigate }) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={item.end}
      aria-label={item.label}
      onClick={event => onNavigate(event, item.to)}
      className={({ isActive }) => cn(
        'group flex items-center justify-center text-app-secondary transition-colors',
        mobile
          ? 'min-h-12 min-w-16 flex-1 flex-col gap-0.5 rounded-xl text-[12px] font-medium'
          : 'mx-auto min-h-12 w-[52px] flex-col gap-1 rounded-xl text-[12px] font-medium',
        isActive && 'bg-app-accent/12 text-app-accent',
        !isActive && 'hover:bg-app-fg/[0.06] hover:text-app-fg',
      )}
    >
      <Icon className="h-5 w-5" aria-hidden="true" />
      <span>{item.label}</span>
    </NavLink>
  );
}

export default function AppShell({ children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { dirty, setDirty } = useUnsavedChanges();
  const [pendingPath, setPendingPath] = useState(null);
  const standalone = location.pathname === '/join';

  const handleNavigate = (event, path) => {
    if (!dirty || location.pathname === path) return;
    event.preventDefault();
    setPendingPath(path);
  };

  const confirmNavigate = () => {
    const path = pendingPath;
    setPendingPath(null);
    setDirty(false);
    if (path) navigate(path);
  };

  if (standalone) return children;

  return (
    <div className="min-h-dvh bg-app-bg text-app-fg">
      <aside
        className="app-glass fixed inset-y-0 left-0 z-50 hidden w-16 flex-col border-y-0 border-l-0 pt-[env(safe-area-inset-top,0px)] md:flex xl:w-[72px]"
        aria-label="主要導覽"
      >
        <div className="flex h-16 items-center justify-center" aria-hidden="true">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-app-accent-fill text-sm font-bold text-white shadow-sm">TR</div>
        </div>
        <nav className="flex flex-1 flex-col gap-2 px-1.5 pt-3">
          {NAV_ITEMS.map(item => <NavItem key={item.to} item={item} onNavigate={handleNavigate} />)}
        </nav>
      </aside>

      <main className="app-shell-content" id="main-content">
        {children}
      </main>

      <nav
        className="app-glass fixed inset-x-0 bottom-0 z-50 flex min-h-[var(--app-tab-height)] items-start gap-1 border-x-0 border-b-0 pl-[max(12px,env(safe-area-inset-left,0px))] pr-[max(12px,env(safe-area-inset-right,0px))] pb-[env(safe-area-inset-bottom,0px)] pt-1.5 md:hidden"
        aria-label="主要導覽"
      >
        {NAV_ITEMS.map(item => <NavItem key={item.to} item={item} mobile onNavigate={handleNavigate} />)}
      </nav>

      <AlertDialog open={Boolean(pendingPath)} onOpenChange={open => { if (!open) setPendingPath(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>捨棄尚未儲存的內容？</AlertDialogTitle>
            <AlertDialogDescription>離開此頁面後，剛才在行程表單中的變更將不會保留。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>繼續編輯</AlertDialogCancel>
            <AlertDialogAction onClick={confirmNavigate} className="bg-app-danger text-white hover:bg-app-danger/90">捨棄並離開</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

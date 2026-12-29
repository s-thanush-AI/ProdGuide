import { useState } from 'react';
import { NavLink, Outlet, useLocation, Link } from 'react-router-dom';
import { LayoutDashboard, ClipboardList, Package, MessageSquareQuote, BarChart3, Database, Settings, Sparkles, Menu, X, ChevronRight, Compass } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/primitives';
import { AskProdGuide } from '@/components/AskProdGuide';

const NAV = [
  { to: '/', label: 'Overview', icon: LayoutDashboard },
  { to: '/decisions', label: 'Decision Center', icon: ClipboardList },
  { to: '/products', label: 'Products', icon: Package },
  { to: '/customer-insights', label: 'Customer Insights', icon: MessageSquareQuote },
  { to: '/sales-profitability', label: 'Sales & Profitability', icon: BarChart3 },
  { to: '/data', label: 'Data Management', icon: Database },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function AppLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const location = useLocation();
  const current = NAV.find(n => location.pathname === n.to || (n.to !== '/' && location.pathname.startsWith(n.to))) || NAV[0];
  const isDetail = location.pathname.startsWith('/products/') && location.pathname !== '/products';

  const sidebar = (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex items-center gap-2.5 px-5 py-5 border-b border-white/10">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-400/90 text-slate-950"><Compass className="h-5 w-5" /></div>
        <div>
          <div className="text-[15px] font-bold tracking-tight">ProdGuide</div>
          <div className="text-[10px] text-sidebar-muted">Decision Intelligence</div>
        </div>
      </div>
      <nav className="flex-1 space-y-1 p-3">
        <div className="px-3 pb-2 pt-1 text-[10px] font-semibold uppercase tracking-wider text-sidebar-muted">Workspace</div>
        {NAV.map(item => (
          <NavLink key={item.to} to={item.to} end={item.to === '/'} onClick={() => setMobileOpen(false)}
            className={({ isActive }) => cn('flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors',
              isActive || (item.to === '/products' && isDetail) ? 'bg-white/12 text-white' : 'text-sidebar-muted hover:bg-white/5 hover:text-white')}>
            <item.icon className="h-4 w-4 shrink-0" />
            {item.label}
          </NavLink>
        ))}
      </nav>
      <div className="border-t border-white/10 p-3">
        <button onClick={() => { setAssistantOpen(true); setMobileOpen(false); }} className="flex w-full items-center gap-2.5 rounded-lg border border-teal-400/25 bg-teal-400/10 px-3 py-2.5 text-left text-xs font-medium text-teal-200 hover:bg-teal-400/15">
          <Sparkles className="h-4 w-4" /> Ask ProdGuide
        </button>
        <div className="mt-3 px-2 text-[10px] leading-relaxed text-sidebar-muted">From product data to smarter business decisions.</div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-background">
      <aside className="hidden w-60 shrink-0 lg:block sticky top-0 h-screen">{sidebar}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setMobileOpen(false)} />
          <div className="relative w-64 h-full">{sidebar}</div>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-border bg-card/95 px-4 backdrop-blur sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation"><Menu className="h-5 w-5" /></Button>
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground truncate">
              <Link to="/" className="hover:text-foreground">Workspace</Link>
              <ChevronRight className="h-3.5 w-3.5 shrink-0" />
              {isDetail ? <><Link to="/products" className="hover:text-foreground">Products</Link><ChevronRight className="h-3.5 w-3.5 shrink-0" /><span className="font-medium text-foreground truncate">Details</span></> : <span className="font-medium text-foreground truncate">{current.label}</span>}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button onClick={() => setAssistantOpen(true)} size="sm" className="gap-1.5"><Sparkles className="h-3.5 w-3.5" /> Ask ProdGuide</Button>
          </div>
        </header>
        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
          <Outlet />
        </main>
      </div>
      <AskProdGuide open={assistantOpen} onClose={() => setAssistantOpen(false)} />
    </div>
  );
}

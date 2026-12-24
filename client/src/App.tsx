import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  LayoutDashboard,
  TrendingUp,
  Activity,
  DollarSign,
  Sparkles,
  LineChart,
  Sliders,
  Database,
  ClipboardCheck,
  ScrollText,
  Shield,
  Server,
  LogOut,
  Building2,
  Globe,
  Menu,
  X,
  Search,
  PanelLeftClose,
  PanelLeftOpen
} from 'lucide-react';
import { SimulationContext } from './components/CarrierSimulationWorkspace';
import { ExecutiveDashboard } from './components/ExecutiveDashboard';
import { TrafficAnalyticsView } from './components/TrafficAnalyticsView';
import { RevenueAnalyticsView } from './components/RevenueAnalyticsView';
import { AiCommercialIntelligenceView } from './components/AiCommercialIntelligenceView';
import { ForecastingDashboardView } from './components/ForecastingDashboardView';
import { OptimisationEngineView } from './components/OptimisationEngineView';
import { DataIntegrationHubView } from './components/DataIntegrationHubView';
import { ApprovalManagementView } from './components/ApprovalManagementView';
import { AuditLogView } from './components/AuditLogView';
import { UserManagementView } from './components/UserManagementView';
import { SystemReadinessView } from './components/SystemReadinessView';
import { LoginScreen } from './components/LoginScreen';
import { useAuth } from './context/AuthContext';
import { AnalyticsFilterState, DEFAULT_ANALYTICS_FILTERS } from './components/analytics/analyticsShared';
import { OperatorsView } from './components/OperatorsView';
import { CompareOperatorsWholesaleView } from './components/CompareOperatorsWholesaleView';
import { CarriersView } from './components/CarriersView';
import { safeParseJson } from './utils/apiUtils';
import { FEATURED_DEMO_COUNTRIES, getCountryFlag } from './utils/countryFlags';

type AppTab =
  | 'dashboard'
  | 'traffic'
  | 'revenue'
  | 'compare'
  | 'intelligence'
  | 'forecasting'
  | 'optimisation'
  | 'integrations'
  | 'approvals'
  | 'audit'
  | 'users'
  | 'readiness'
  | 'operators'
  | 'carriers';

const VALID_TABS: AppTab[] = [
  'dashboard',
  'traffic',
  'revenue',
  'compare',
  'intelligence',
  'forecasting',
  'optimisation',
  'integrations',
  'approvals',
  'audit',
  'users',
  'readiness',
  'operators',
  'carriers'
];

function readValidatedTab(): AppTab {
  const saved = localStorage.getItem('wholesale_active_tab');
  return VALID_TABS.includes(saved as AppTab) ? (saved as AppTab) : 'dashboard';
}

function readValidatedContext(): SimulationContext | null {
  try {
    const raw = localStorage.getItem('wholesale_simulation_context');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      localStorage.removeItem('wholesale_simulation_context');
      return null;
    }
    const country = String(parsed.destinationCountry || parsed.country || '').trim();
    const operator = String(parsed.destinationOperator || parsed.operator || '').trim();
    if (!country || !operator) {
      localStorage.removeItem('wholesale_simulation_context');
      return null;
    }
    return {
      ...parsed,
      sourceOperator: 'Mobily',
      country,
      operator,
      destinationCountry: country,
      destinationOperator: operator
    };
  } catch {
    localStorage.removeItem('wholesale_simulation_context');
    return null;
  }
}

interface NavItem {
  id: AppTab;
  label: string;
  section: string;
  icon: React.FC<{ className?: string }>;
  requiredPermission?: string;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Executive Dashboard', section: 'Analytics', icon: LayoutDashboard, requiredPermission: 'dashboard:read' },
  { id: 'traffic', label: 'Traffic Analytics', section: 'Analytics', icon: Activity, requiredPermission: 'analytics:read' },
  { id: 'revenue', label: 'Revenue & Cost', section: 'Analytics', icon: DollarSign, requiredPermission: 'analytics:read' },
  { id: 'compare', label: 'Profitability Ranking', section: 'Analytics', icon: TrendingUp, requiredPermission: 'analytics:read' },
  { id: 'intelligence', label: 'Commercial Insights', section: 'Planning', icon: Sparkles, requiredPermission: 'intelligence:read' },
  { id: 'forecasting', label: 'Forecasting', section: 'Planning', icon: LineChart, requiredPermission: 'forecasting:read' },
  { id: 'optimisation', label: 'Optimisation Studio', section: 'Planning', icon: Sliders, requiredPermission: 'optimisation:use' },
  { id: 'operators', label: 'Operators & Sims', section: 'Operations', icon: Building2, requiredPermission: 'simulations:read' },
  { id: 'carriers', label: 'Carriers & Routes', section: 'Operations', icon: Globe, requiredPermission: 'data:read' },
  { id: 'integrations', label: 'Data & Import', section: 'Operations', icon: Database, requiredPermission: 'data:read' },
  { id: 'approvals', label: 'Approvals', section: 'Governance', icon: ClipboardCheck, requiredPermission: 'approvals:read' },
  { id: 'audit', label: 'Audit Trail', section: 'Governance', icon: ScrollText, requiredPermission: 'audit:read' },
  { id: 'users', label: 'Users & Roles', section: 'Governance', icon: Shield, requiredPermission: 'users:manage' },
  { id: 'readiness', label: 'System Readiness', section: 'Governance', icon: Server, requiredPermission: 'security:manage' }
];

const PAGE_TITLES: Record<AppTab, string> = {
  dashboard: 'Executive Dashboard',
  traffic: 'Traffic Analytics',
  revenue: 'Revenue & Cost Analytics',
  compare: 'Profitability Ranking',
  intelligence: 'Commercial Insights',
  forecasting: 'Forecasting & Opportunities',
  optimisation: 'Optimisation Studio',
  integrations: 'Data & Import Hub',
  approvals: 'Approval Management',
  audit: 'Audit Trail',
  users: 'Users & Security',
  readiness: 'System Readiness',
  operators: 'Operators & Simulations',
  carriers: 'Carriers & Routes'
};

export function App() {
  const { user, loading: authLoading, hasPermission, logout } = useAuth();
  const [activeTab, setActiveTab] = useState<AppTab>(readValidatedTab);
  const [simulationContext, setSimulationContext] = useState<SimulationContext | null>(readValidatedContext);
  const [analyticsFilters, setAnalyticsFilters] = useState<AnalyticsFilterState>({
    ...DEFAULT_ANALYTICS_FILTERS,
    mode: 'demo_sample'
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [optInitialCountry, setOptInitialCountry] = useState<string | null>('MALAYSIA');

  // Global Country Search with Flags
  const [allCountries, setAllCountries] = useState<string[]>([...FEATURED_DEMO_COUNTRIES]);
  const [countrySearch, setCountrySearch] = useState<string>('');
  const [searchDropdownOpen, setSearchDropdownOpen] = useState<boolean>(false);
  const [selectedGlobalCountry, setSelectedGlobalCountry] = useState<string>('');
  const searchRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!user) return;
    fetch('/api/mno/countries')
      .then(res => safeParseJson(res, { countries: [] }))
      .then(data => {
        const list: string[] = Array.isArray(data.countries)
          ? data.countries.map((c: any) => String(c.country || '').toUpperCase()).filter(Boolean)
          : [];
        const merged = Array.from(new Set([...FEATURED_DEMO_COUNTRIES, ...list]));
        setAllCountries(merged);
      })
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const filteredCountryMatches = useMemo(() => {
    const q = countrySearch.trim().toLowerCase();
    const list = q
      ? allCountries.filter(c => c.toLowerCase().includes(q))
      : [...FEATURED_DEMO_COUNTRIES];
    return list.slice(0, 12);
  }, [allCountries, countrySearch]);

  useEffect(() => {
    if (!user) return;
    const item = NAV_ITEMS.find(n => n.id === activeTab);
    if (item?.requiredPermission && !hasPermission(item.requiredPermission)) {
      setActiveTab('dashboard');
      localStorage.setItem('wholesale_active_tab', 'dashboard');
    }
  }, [user, activeTab, hasPermission]);

  const updateTab = (tab: AppTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
    localStorage.setItem('wholesale_active_tab', tab);
    window.scrollTo({ top: 0 });
  };

  const handleGlobalCountrySelect = (country: string) => {
    const upper = country.toUpperCase();
    setSelectedGlobalCountry(upper);
    setCountrySearch('');
    setSearchDropdownOpen(false);
    setAnalyticsFilters(prev => ({ ...prev, country: upper, operator: '' }));
    if (activeTab === 'operators' || activeTab === 'carriers') {
      localStorage.setItem('wholesale_selected_country', upper);
    } else if (activeTab !== 'dashboard' && activeTab !== 'traffic' && activeTab !== 'revenue') {
      updateTab('dashboard');
    }
  };

  const handleClearGlobalCountry = () => {
    setSelectedGlobalCountry('');
    setCountrySearch('');
    setAnalyticsFilters(prev => ({ ...prev, country: '', operator: '' }));
  };

  const handleSelectOperator = (country: string, operatorName: string, simId?: string) => {
    const ctx: SimulationContext = {
      simId,
      sourceOperatorData: { operatorName: 'Mobily', country: 'Saudi Arabia' },
      sourceOperator: 'Mobily',
      country,
      operator: operatorName,
      destinationCountry: country,
      destinationOperator: operatorName
    };
    setSimulationContext(ctx);
    localStorage.setItem('wholesale_selected_country', country);
    localStorage.setItem('wholesale_simulation_context', JSON.stringify(ctx));
    updateTab('operators');
  };

  const handleOpenOptimisationStudio = (country?: string) => {
    setOptInitialCountry(country || 'MALAYSIA');
    updateTab('optimisation');
  };

  const handleSelectCountryOnly = (country: string) => {
    setSelectedGlobalCountry(country.toUpperCase());
    setAnalyticsFilters(prev => ({ ...prev, country: country.toUpperCase(), operator: '' }));
    setSimulationContext(null);
    localStorage.removeItem('wholesale_simulation_context');
    localStorage.setItem('wholesale_selected_country', country.toUpperCase());
    updateTab('operators');
  };

  const handleClearContext = () => {
    setSimulationContext(null);
    localStorage.removeItem('wholesale_simulation_context');
  };

  const handleViewSimulationFromCompare = (sim: any) => {
    const country = sim.destinationCountry || sim.country || '';
    const operator = sim.destinationOperator || sim.operator || sim.name;
    if (!country || !operator) return;
    handleSelectOperator(country, operator, sim.id);
  };

  const handleSelectRouteSimulation = (context: {
    country: string;
    operator: string;
    destinationCountry?: string;
    carrier?: string;
  }) => {
    const country = context.destinationCountry || context.country || '';
    const operator = context.carrier || context.operator || '';
    if (!country || !operator) return;
    const ctx: SimulationContext = {
      ...context,
      sourceOperator: 'Mobily',
      destinationCountry: country,
      destinationOperator: operator
    };
    setSimulationContext(ctx);
    localStorage.setItem('wholesale_selected_country', country);
    localStorage.setItem('wholesale_simulation_context', JSON.stringify(ctx));
    updateTab('operators');
  };

  const renderSidebarContent = () => {
    const sections = ['Analytics', 'Planning', 'Operations', 'Governance'];
    return (
      <div className="flex flex-col h-full bg-[#071a38] text-slate-200 select-none border-r border-[#0d2a56]">
        {/* Mobileum Brand Header */}
        <div className="h-12 px-3 flex items-center justify-between border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 bg-white p-0.5 flex items-center justify-center shrink-0">
              <img src="/mobileum-logo.png" alt="Mobileum" className="w-full h-full object-contain" />
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0 leading-tight">
                <div className="text-[12px] font-bold text-white tracking-wide uppercase truncate">
                  Mobileum
                </div>
                <div className="text-[9px] font-medium text-[#7fb2ff] uppercase tracking-widest truncate">
                  Wholesale Analysis
                </div>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1 text-slate-400 hover:text-white"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Links — Zero Platform Status Box */}
        <nav className="flex-1 py-2.5 overflow-y-auto space-y-3">
          {sections.map(section => {
            const visibleItems = NAV_ITEMS.filter(
              item =>
                item.section === section &&
                (!item.requiredPermission || hasPermission(item.requiredPermission))
            );
            if (visibleItems.length === 0) return null;
            return (
              <div key={section}>
                {!sidebarCollapsed && (
                  <div className="px-3.5 pb-1 text-[9px] font-bold uppercase tracking-widest text-[#7091bd]">
                    {section}
                  </div>
                )}
                <div className="space-y-0.5">
                  {visibleItems.map(item => {
                    const Icon = item.icon;
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => updateTab(item.id)}
                        title={sidebarCollapsed ? item.label : undefined}
                        className={`w-full flex items-center gap-2.5 px-3 py-2 text-[12px] font-medium transition-colors cursor-pointer border-l-[3px] ${
                          active
                            ? 'bg-[#0e3268] text-white border-[#388bff] font-semibold'
                            : 'text-[#c3d3ea] border-transparent hover:bg-[#0b254c] hover:text-white'
                        } ${sidebarCollapsed ? 'justify-center px-0' : ''}`}
                      >
                        <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#66a8ff]' : 'text-[#89a6ce]'}`} />
                        {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        {/* Bottom Collapse Button */}
        <div className="p-2 border-t border-white/10 hidden lg:block shrink-0">
          <button
            type="button"
            onClick={() => setSidebarCollapsed(prev => !prev)}
            className="w-full flex items-center justify-center gap-2 px-2 py-1.5 text-[11px] font-medium text-[#89a6ce] hover:text-white hover:bg-[#0b254c] transition-colors cursor-pointer"
          >
            {sidebarCollapsed ? <PanelLeftOpen className="w-3.5 h-3.5" /> : <PanelLeftClose className="w-3.5 h-3.5" />}
            {!sidebarCollapsed && <span>Collapse</span>}
          </button>
        </div>
      </div>
    );
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#eaeff5] flex items-center justify-center">
        <div className="text-center space-y-2">
          <div className="w-7 h-7 border-[3px] border-[#0044b8] border-t-transparent animate-spin mx-auto" />
          <p className="text-xs font-semibold text-[#071a38]">Loading…</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginScreen />;
  }

  return (
    <div className="min-h-screen bg-[#eaeff5] text-[#071a38]">
      {/* Truly Fixed Sidebar — NEVER moves on scroll */}
      <aside
        className={`hidden lg:block fixed inset-y-0 left-0 z-40 transition-all duration-150 ${
          sidebarCollapsed ? 'w-14' : 'w-56'
        }`}
      >
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-[#071a38]/60" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-60 max-w-[85vw] h-full">{renderSidebarContent()}</aside>
        </div>
      )}

      {/* Main Content Wrapper Offset by Fixed Sidebar */}
      <div className={`min-h-screen flex flex-col transition-all duration-150 ${sidebarCollapsed ? 'lg:ml-14' : 'lg:ml-56'}`}>
        {/* Clean Minimal Top Bar with Working Country Search + Flags */}
        <header className="h-12 bg-white border-b border-[#c9d4e3] fixed top-0 right-0 left-0 z-30 flex items-center justify-between gap-4 px-4 transition-all duration-150">
          <div className={`flex items-center justify-between gap-3 w-full ${sidebarCollapsed ? 'lg:pl-14' : 'lg:pl-56'}`}>
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-1.5 border border-[#c9d4e3] text-[#071a38] hover:bg-[#f0f4fa]"
                aria-label="Open navigation"
              >
                <Menu className="w-4 h-4" />
              </button>
              <h1 className="text-[13px] font-bold uppercase tracking-wide text-[#071a38] truncate">
                {PAGE_TITLES[activeTab]}
              </h1>
              {selectedGlobalCountry && (
                <button
                  type="button"
                  onClick={handleClearGlobalCountry}
                  className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-[#eff4ff] border border-[#0044b8] text-[11px] font-bold text-[#0044b8] hover:bg-[#dbeafe] cursor-pointer"
                  title="Clear active country filter"
                >
                  <span>{getCountryFlag(selectedGlobalCountry)}</span>
                  <span>{selectedGlobalCountry}</span>
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {/* Working Global Country Search with Flags */}
            <div className="flex items-center gap-3">
              <div className="relative hidden sm:block" ref={searchRef}>
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-slate-500 pointer-events-none" />
                <input
                  type="text"
                  value={countrySearch}
                  onFocus={() => setSearchDropdownOpen(true)}
                  onChange={e => {
                    setCountrySearch(e.target.value);
                    setSearchDropdownOpen(true);
                  }}
                  placeholder="Search country (Malaysia, Australia…)"
                  className="w-56 md:w-64 pl-8 pr-3 py-1.5 text-[11px] font-medium border border-[#9fb3ce] bg-[#f8fafd] focus:bg-white focus:border-[#0044b8] focus:outline-none text-[#071a38]"
                />
                {searchDropdownOpen && (
                  <div className="absolute right-0 mt-1 w-64 bg-white border border-[#071a38] shadow-lg z-50 max-h-72 overflow-y-auto">
                    <div className="px-2.5 py-1 bg-[#f0f4fa] border-b border-[#c9d4e3] text-[9px] font-bold uppercase tracking-wider text-slate-500">
                      {countrySearch.trim() ? 'Matching Countries' : 'Key Markets'}
                    </div>
                    {filteredCountryMatches.length === 0 ? (
                      <div className="px-3 py-2.5 text-[11px] text-slate-500">No country found.</div>
                    ) : (
                      filteredCountryMatches.map(c => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => handleGlobalCountrySelect(c)}
                          className={`w-full text-left px-3 py-2 text-[11px] font-semibold flex items-center justify-between hover:bg-[#eff4ff] hover:text-[#0044b8] border-b border-[#f1f5f9] cursor-pointer ${
                            selectedGlobalCountry === c ? 'bg-[#eff4ff] text-[#0044b8]' : 'text-[#071a38]'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <span className="text-sm leading-none">{getCountryFlag(c)}</span>
                            <span>{c}</span>
                          </span>
                          {(c === 'MALAYSIA' || c === 'AUSTRALIA') && (
                            <span className="text-[9px] font-bold uppercase px-1 bg-[#071a38] text-white">Focus</span>
                          )}
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              {/* Clean User Profile & Sign Out */}
              <div className="flex items-center gap-2 pl-2 border-l border-[#c9d4e3] shrink-0">
                <div className="hidden md:block text-right leading-tight">
                  <div className="text-[11px] font-bold text-[#071a38]">{user.displayName}</div>
                  <div className="text-[9px] font-semibold uppercase text-[#0044b8]">{user.role.replace(/_/g, ' ')}</div>
                </div>
                <button
                  type="button"
                  onClick={logout}
                  title="Sign Out"
                  className="inline-flex items-center gap-1 px-2 py-1 border border-[#9fb3ce] bg-white hover:bg-[#fef3f2] hover:text-[#b42318] hover:border-[#fecdca] text-[10px] font-bold uppercase text-[#071a38] cursor-pointer"
                >
                  <LogOut className="w-3 h-3" />
                  <span className="hidden md:inline">Exit</span>
                </button>
              </div>
            </div>
          </div>
        </header>

        {/* Main Workspace — Compact Padding, Offset for Fixed 48px Top Bar */}
        <main className="flex-1 w-full max-w-[1680px] mx-auto pt-14 px-3.5 pb-5">
          <div className={activeTab === 'dashboard' ? 'block' : 'hidden'}>
            <ExecutiveDashboard
              externalCountry={selectedGlobalCountry}
              onExternalCountryChange={c => {
                setSelectedGlobalCountry(c);
                setAnalyticsFilters(prev => ({ ...prev, country: c, operator: '' }));
              }}
              onNavigateToOperator={handleSelectOperator}
              onNavigateToCountry={handleSelectCountryOnly}
              onNavigateToRanking={() => updateTab('compare')}
            />
          </div>

          <div className={activeTab === 'traffic' ? 'block' : 'hidden'}>
            <TrafficAnalyticsView
              filters={analyticsFilters}
              onFiltersChange={setAnalyticsFilters}
              onNavigateToOperator={handleSelectOperator}
            />
          </div>

          <div className={activeTab === 'revenue' ? 'block' : 'hidden'}>
            <RevenueAnalyticsView
              filters={analyticsFilters}
              onFiltersChange={setAnalyticsFilters}
              onNavigateToOperator={handleSelectOperator}
            />
          </div>

          <div className={activeTab === 'compare' ? 'block' : 'hidden'}>
            <CompareOperatorsWholesaleView
              onViewSimulation={handleViewSimulationFromCompare}
              activeTab={activeTab}
            />
          </div>

          <div className={activeTab === 'intelligence' ? 'block' : 'hidden'}>
            <AiCommercialIntelligenceView onOpenInSimulator={handleSelectOperator} />
          </div>

          <div className={activeTab === 'forecasting' ? 'block' : 'hidden'}>
            <ForecastingDashboardView onOpenInSimulator={handleSelectOperator} />
          </div>

          <div className={activeTab === 'optimisation' ? 'block' : 'hidden'}>
            <OptimisationEngineView
              initialCountry={optInitialCountry}
              onNavigateToOperators={c => {
                if (c) handleSelectCountryOnly(c);
                else updateTab('operators');
              }}
            />
          </div>

          <div className={activeTab === 'integrations' ? 'block' : 'hidden'}>
            <DataIntegrationHubView />
          </div>

          <div className={activeTab === 'approvals' ? 'block' : 'hidden'}>
            <ApprovalManagementView />
          </div>

          <div className={activeTab === 'audit' && hasPermission('audit:read') ? 'block' : 'hidden'}>
            <AuditLogView />
          </div>

          <div className={activeTab === 'users' && hasPermission('users:manage') ? 'block' : 'hidden'}>
            <UserManagementView />
          </div>

          <div className={activeTab === 'readiness' && hasPermission('security:manage') ? 'block' : 'hidden'}>
            <SystemReadinessView />
          </div>

          <div className={activeTab === 'operators' ? 'block' : 'hidden'}>
            <OperatorsView
              selectedContext={simulationContext}
              onSelectOperator={(country, op) => handleSelectOperator(country, op)}
              onClearContext={handleClearContext}
              onOpenOptimisationStudio={handleOpenOptimisationStudio}
            />
          </div>

          <div className={activeTab === 'carriers' ? 'block' : 'hidden'}>
            <CarriersView onSelectRouteSimulation={handleSelectRouteSimulation} />
          </div>
        </main>
      </div>
    </div>
  );
}

export default App;

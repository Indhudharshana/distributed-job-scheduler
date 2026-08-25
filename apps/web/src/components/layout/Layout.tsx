import React, { useState } from 'react';
import {
  LayoutDashboard,
  Layers,
  ListOrdered,
  Cpu,
  Skull,
  RotateCcw,
  Activity,
  LogOut,
  ChevronRight,
  RefreshCw,
  FolderKanban,
  CheckCircle2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.js';
import { Badge } from '../ui/index.js';

export interface LayoutProps {
  children: React.ReactNode;
  activeTab: string;
  onNavigate: (tab: string, extraId?: string) => void;
  isRefreshing?: boolean;
  onManualRefresh?: () => void;
}

export const Layout: React.FC<LayoutProps> = ({
  children,
  activeTab,
  onNavigate,
  isRefreshing = false,
  onManualRefresh,
}) => {
  const { user, organization, logout } = useAuth();
  const [isCollapsed, setIsCollapsed] = useState(false);

  const navigationItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'projects', label: 'Projects', icon: FolderKanban },
    { id: 'queues', label: 'Queues', icon: Layers },
    { id: 'jobs', label: 'Jobs Explorer', icon: ListOrdered },
    { id: 'workers', label: 'Worker Fleet', icon: Cpu },
    { id: 'dead-letter', label: 'Dead Letter Queue', icon: Skull, highlight: true },
    { id: 'retry-policies', label: 'Retry Policies', icon: RotateCcw },
    { id: 'health', label: 'System Health', icon: Activity },
  ];

  return (
    <div className="flex h-screen bg-[#070b14] text-gray-100 overflow-hidden font-sans">
      {/* Sidebar */}
      <aside
        className={`${
          isCollapsed ? 'w-20' : 'w-64'
        } bg-[#0b0f19] border-r border-[#1e293b] flex flex-col justify-between transition-all duration-300 z-20 shrink-0`}
      >
        <div>
          {/* Brand Header */}
          <div className="h-16 flex items-center px-6 border-b border-[#1e293b] gap-3">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-blue-600 to-cyan-500 flex items-center justify-center font-bold text-white shadow-lg shadow-blue-500/20 shrink-0">
              ⚡
            </div>
            {!isCollapsed && (
              <div className="overflow-hidden">
                <h1 className="text-sm font-bold tracking-tight text-white truncate">Distributed Job Scheduler</h1>
                <p className="text-[10px] font-mono text-cyan-400 uppercase tracking-widest">Job Scheduler</p>
              </div>
            )}
          </div>

          {/* Org & Project Selector */}
          {!isCollapsed && organization && (
            <div className="px-4 py-3 border-b border-[#1e293b]/60 bg-[#0d1322]">
              <div className="flex items-center justify-between text-xs text-gray-400">
                <span className="truncate font-medium text-gray-200">{organization.name}</span>
                <Badge size="sm" variant="info">
                  Tenant
                </Badge>
              </div>
            </div>
          )}

          {/* Navigation Links */}
          <nav className="p-3 space-y-1">
            {navigationItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => onNavigate(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-medium transition-all duration-150 cursor-pointer ${
                    isActive
                      ? 'bg-blue-600/15 text-blue-400 border border-blue-500/30 shadow-sm'
                      : 'text-gray-400 hover:text-gray-200 hover:bg-[#131b2e]'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive
                        ? 'text-blue-400'
                        : item.highlight
                        ? 'text-rose-400/80'
                        : 'text-gray-400'
                    }`}
                  />
                  {!isCollapsed && (
                    <span className="flex-1 text-left truncate">{item.label}</span>
                  )}
                  {!isCollapsed && isActive && (
                    <ChevronRight className="w-3.5 h-3.5 text-blue-400" />
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* User Info & Logout */}
        <div className="p-3 border-t border-[#1e293b] space-y-2">
          {!isCollapsed && user && (
            <div className="flex items-center gap-3 px-3 py-2 rounded-xl bg-[#101726] border border-[#1e293b]">
              <div className="w-7 h-7 rounded-lg bg-blue-500/20 text-blue-400 flex items-center justify-center font-bold text-xs shrink-0">
                {user.fullName.charAt(0)}
              </div>
              <div className="overflow-hidden flex-1">
                <p className="text-xs font-medium text-gray-200 truncate">{user.fullName}</p>
                <p className="text-[10px] text-gray-500 truncate">{user.email}</p>
              </div>
            </div>
          )}

          <button
            onClick={logout}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-medium text-gray-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!isCollapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Main Content Viewport */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Navbar */}
        <header className="h-16 bg-[#0b0f19]/80 backdrop-blur-md border-b border-[#1e293b] flex items-center justify-between px-8 shrink-0 z-10">
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-semibold capitalize text-gray-200">
              {activeTab.replace('-', ' ')}
            </h2>
            <div className="h-4 w-px bg-[#1e293b]" />
            <Badge variant="success" size="sm" dot>
              Cluster Active
            </Badge>
          </div>

          <div className="flex items-center gap-4">
            {onManualRefresh && (
              <button
                onClick={onManualRefresh}
                disabled={isRefreshing}
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs text-gray-300 hover:text-white bg-[#131b2e] hover:bg-[#1c2742] border border-[#243356] transition-all cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-blue-400' : ''}`} />
                <span>Refresh</span>
              </button>
            )}
          </div>
        </header>

        {/* Scrollable Page Body */}
        <main className="flex-1 overflow-y-auto p-8 bg-[#070b14]">{children}</main>
      </div>
    </div>
  );
};

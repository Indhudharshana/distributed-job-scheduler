import React, { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext.js';
import { Layout } from './components/layout/Layout.js';
import { LoadingSpinner } from './components/ui/LoadingSpinner.js';

// Pages
import { LoginPage } from './pages/LoginPage.js';
import { DashboardPage } from './pages/DashboardPage.js';
import { ProjectsPage } from './pages/ProjectsPage.js';
import { QueuesPage } from './pages/QueuesPage.js';
import { QueueDetailsPage } from './pages/QueueDetailsPage.js';
import { JobsPage } from './pages/JobsPage.js';
import { JobDetailsPage } from './pages/JobDetailsPage.js';
import { WorkersPage } from './pages/WorkersPage.js';
import { DeadLetterPage } from './pages/DeadLetterPage.js';
import { RetryPoliciesPage } from './pages/RetryPoliciesPage.js';
import { SystemHealthPage } from './pages/SystemHealthPage.js';

const MainApp: React.FC = () => {
  const { isAuthenticated, isLoading } = useAuth();
  const [activeTab, setActiveTab] = useState('dashboard');
  const [extraId, setExtraId] = useState<string | undefined>(undefined);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const handleNavigate = (tab: string, id?: string) => {
    setActiveTab(tab);
    setExtraId(id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleManualRefresh = () => {
    setIsRefreshing(true);
    setTimeout(() => setIsRefreshing(false), 600);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#070b14] flex items-center justify-center">
        <LoadingSpinner size="lg" label="Initializing Distributed Job Scheduler UI..." />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <LoginPage />;
  }

  const renderActivePage = () => {
    switch (activeTab) {
      case 'dashboard':
        return <DashboardPage onNavigate={handleNavigate} />;
      case 'projects':
        return <ProjectsPage onNavigate={handleNavigate} />;
      case 'queues':
        return <QueuesPage onNavigate={handleNavigate} />;
      case 'queue-details':
        return <QueueDetailsPage queueId={extraId || ''} onNavigate={handleNavigate} />;
      case 'jobs':
        return <JobsPage initialQueueId={extraId} onNavigate={handleNavigate} />;
      case 'job-details':
        return <JobDetailsPage jobId={extraId || ''} onNavigate={handleNavigate} />;
      case 'workers':
        return <WorkersPage />;
      case 'dead-letter':
        return <DeadLetterPage onNavigate={handleNavigate} />;
      case 'retry-policies':
        return <RetryPoliciesPage />;
      case 'health':
        return <SystemHealthPage />;
      default:
        return <DashboardPage onNavigate={handleNavigate} />;
    }
  };

  return (
    <Layout
      activeTab={activeTab}
      onNavigate={handleNavigate}
      isRefreshing={isRefreshing}
      onManualRefresh={handleManualRefresh}
    >
      {renderActivePage()}
    </Layout>
  );
};

export function App() {
  return (
    <AuthProvider>
      <MainApp />
    </AuthProvider>
  );
}

export default App;

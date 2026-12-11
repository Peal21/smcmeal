import { useAuth } from '@/hooks/useAuth';
import StudentDashboard from '@/components/meal/StudentDashboard';
import ManagerDashboard from '@/components/meal/ManagerDashboard';
import AppHeader from '@/components/meal/AppHeader';
import CampusBackdrop from '@/components/meal/CampusBackdrop';

export default function Dashboard() {
  const { isManager, isAdmin, isHistoricalManager, adminMode } = useAuth();

  return (
    <div className="min-h-screen bg-canvas/70 text-foreground relative selection:bg-brand-100 selection:text-brand-700">
      {/* Living background: aurora drift + crossfading campus photos */}
      <CampusBackdrop />
      {/* Main Content */}
      <div className="relative z-10 flex flex-col min-h-screen">
        <AppHeader />
        <main className="flex-1 container mx-auto px-3 sm:px-6 py-4 sm:py-8 max-w-6xl">
          {adminMode && (isManager || isAdmin || isHistoricalManager) ? (
            <ManagerDashboard />
          ) : (
            <StudentDashboard />
          )}
        </main>
      </div>
    </div>
  );
}

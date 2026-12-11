import { useAuth } from '@/hooks/useAuth';
import StudentDashboard from '@/components/meal/StudentDashboard';
import ManagerDashboard from '@/components/meal/ManagerDashboard';
import AppHeader from '@/components/meal/AppHeader';
import CampusBackdrop from '@/components/meal/CampusBackdrop';

export default function Dashboard() {
  const { isManager, isAdmin, isHistoricalManager, adminMode } = useAuth();

  return (
    <div className="min-h-screen bg-slate-50/60 dark:bg-[#0B0F17] text-foreground relative selection:bg-emerald-500/20 selection:text-emerald-700 dark:selection:text-emerald-300">
      {/* Campus photos + vivid emerald/teal/sky wash behind everything */}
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

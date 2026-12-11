import { useAuth } from '@/hooks/useAuth';
import { useScrolled } from '@/hooks/useScrolled';
import { Button } from '@/components/ui/button';
import { UtensilsCrossed, LogOut, User, Sun, Moon, Settings, GraduationCap } from 'lucide-react';
import { useTheme } from 'next-themes';
import { playClickSound } from '@/lib/sounds';

export default function AppHeader() {
  const { profile, signOut, isManager, isAdmin, isHistoricalManager, adminMode, enableAdminMode, disableAdminMode } = useAuth();
  const { theme, setTheme } = useTheme();
  // Header intensifies (more blur/saturation + blue accent edge) once
  // the user scrolls past the top (dynamic v3).
  const scrolled = useScrolled(24);

  const roleLabel = isAdmin ? 'অ্যাডমিন' : isManager ? 'ম্যানেজার' : null;

  return (
    <header className={`sticky top-0 z-50 h-14 border-b border-hairline bg-canvas/80 backdrop-blur-[12px] transition-[background-color,box-shadow,border-color] duration-300 ${scrolled ? 'header-scrolled' : ''}`}>
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
        {/* Brand */}
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <div className="btn-gradient flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-white transition-transform hover:scale-105">
            <UtensilsCrossed className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate font-bengali text-base font-bold leading-tight text-ink">
              সাতক্ষীরা মেডিকেল কলেজ
            </h1>
            <p className="font-bengali text-xs text-ink-muted">
              মিল ম্যানেজমেন্ট সিস্টেম
            </p>
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Quick toggle for privileged users */}
          {(isManager || isAdmin || isHistoricalManager) && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                playClickSound();
                if (adminMode) disableAdminMode(); else enableAdminMode();
              }}
              className="h-8 rounded-md border-hairline bg-sunken px-2 font-bengali text-xs font-semibold text-ink-secondary hover:bg-surface-3 hover:text-ink sm:px-3"
            >
              {adminMode ? (
                <>
                  <GraduationCap className="h-3.5 w-3.5 sm:mr-1.5" />
                  <span className="hidden sm:inline">ছাত্র ভিউ</span>
                </>
              ) : (
                <>
                  <Settings className="h-3.5 w-3.5 sm:mr-1.5" />
                  <span className="hidden sm:inline">ম্যানেজার ভিউ</span>
                </>
              )}
            </Button>
          )}

          {/* Theme switcher */}
          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              playClickSound();
              setTheme(theme === 'dark' ? 'light' : 'dark');
            }}
            className="h-8 w-8 rounded-md text-ink-secondary hover:bg-sunken hover:text-ink"
            title="Theme"
          >
            <Sun className="h-4 w-4 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
            <Moon className="absolute h-4 w-4 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
          </Button>

          {/* Profile Name */}
          {profile?.full_name && (
            <div className="hidden items-center gap-2 border-l border-hairline pl-2 sm:flex">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-sunken text-ink-secondary">
                <User className="h-3.5 w-3.5" />
              </div>
              <div className="flex flex-col text-left">
                <span className="font-bengali text-xs font-semibold leading-tight text-ink">
                  {profile.full_name}
                </span>
                {roleLabel && (
                  <span className="mt-0.5 inline-flex w-fit rounded-full bg-sunken px-2 py-px font-bengali text-xs font-semibold text-ink-secondary">
                    {roleLabel}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Logout */}
          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              playClickSound();
              signOut();
            }}
            className="h-8 w-8 rounded-md text-ink-muted hover:bg-danger-bg hover:text-danger"
            title="লগআউট"
          >
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </header>
  );
}

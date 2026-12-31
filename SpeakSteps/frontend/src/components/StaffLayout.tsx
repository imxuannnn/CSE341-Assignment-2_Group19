import { useState, type ReactNode } from 'react';
import {
  Accessibility,
  Activity,
  AudioLines,
  ClipboardList,
  AudioWaveform,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  Smile,
  UserCog,
  Users,
  X,
} from 'lucide-react';

export type StaffRoute =
  | 'admin-dashboard'
  | 'admin-users'
  | 'admin-teachers'
  | 'staff-students'
  | 'staff-student-form'
  | 'staff-student-profile'
  | 'staff-classes'
  | 'admin-roles'
  | 'admin-content'
  | 'admin-activity'
  | 'teacher-dashboard'
  | 'teacher-pronunciation'
  | 'teacher-progress'
  | 'teacher-lessons'
  | 'staff-accessibility'
  | 'staff-settings';

interface StaffLayoutProps {
  role: 'Administrator' | 'Teacher';
  userName: string;
  activeRoute: StaffRoute;
  title: string;
  subtitle: string;
  headerAction?: ReactNode;
  onNavigate: (route: StaffRoute) => void;
  onNavigateLanding: () => void;
  onLogout: () => void;
  children: ReactNode;
}

export function StaffLayout({
  role,
  userName,
  activeRoute,
  title,
  subtitle,
  headerAction,
  onNavigate,
  onNavigateLanding,
  onLogout,
  children,
}: StaffLayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const adminNav: Array<{ route: StaffRoute; label: string; icon: typeof LayoutDashboard }> = [
    { route: 'admin-dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { route: 'admin-users', label: 'User Management', icon: UserCog },
    { route: 'admin-teachers', label: 'Teacher Management', icon: GraduationCap },
    { route: 'staff-students', label: 'Student Management', icon: Smile },
    { route: 'staff-classes', label: 'Class Management', icon: Users },
    { route: 'admin-content', label: 'Content Approval', icon: AudioLines },
    { route: 'teacher-progress', label: 'Student Progress', icon: Activity },
    { route: 'admin-roles', label: 'Role & Permissions', icon: ShieldCheck },
    { route: 'staff-accessibility', label: 'Accessibility', icon: Accessibility },
    { route: 'staff-settings', label: 'Settings', icon: Settings },
  ];

  const teacherNav: Array<{ route: StaffRoute; label: string; icon: typeof LayoutDashboard }> = [
    { route: 'teacher-dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { route: 'staff-students', label: 'My Students', icon: Smile },
    { route: 'staff-classes', label: 'My Classes', icon: Users },
    { route: 'teacher-pronunciation', label: 'Pronunciation Content', icon: AudioLines },
    { route: 'teacher-lessons', label: 'Lesson Plans', icon: ClipboardList },
    { route: 'teacher-progress', label: 'Student Progress', icon: Activity },
    { route: 'staff-accessibility', label: 'Accessibility', icon: Accessibility },
    { route: 'staff-settings', label: 'Settings', icon: Settings },
  ];

  const navItems = role === 'Administrator' ? adminNav : teacherNav;

  const isRouteActive = (itemRoute: StaffRoute) => {
    if (itemRoute === activeRoute) return true;
    if (itemRoute === 'admin-dashboard' && activeRoute === 'admin-activity') return true;
    if (
      itemRoute === 'staff-students' &&
      (activeRoute === 'staff-student-form' || activeRoute === 'staff-student-profile')
    ) {
      return true;
    }
    return false;
  };

  const renderNavLinks = (closeOnPick: boolean) => (
    <nav className="flex flex-col gap-1.5" aria-label={`${role} navigation`}>
      {navItems.map((item) => {
        const Icon = item.icon;
        const active = isRouteActive(item.route);
        return (
          <button
            key={item.route}
            type="button"
            onClick={() => {
              onNavigate(item.route);
              if (closeOnPick) setMobileOpen(false);
            }}
            aria-current={active ? 'page' : undefined}
            className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-full font-headline font-bold text-sm text-left transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              active
                ? 'bg-primary-container text-on-primary-container'
                : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
            }`}
          >
            <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span className="truncate">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-surface text-on-surface">
      {/* Desktop Persistent Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 min-h-screen bg-surface-container-lowest border-r border-outline-variant p-6 justify-between sticky top-0 h-screen">
        <div className="flex flex-col gap-8">
          <button
            type="button"
            onClick={onNavigateLanding}
            className="flex items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-primary rounded-lg cursor-pointer"
          >
            <span className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-primary-container text-primary shrink-0">
              <AudioWaveform className="w-5 h-5" aria-hidden="true" />
            </span>
            <div>
              <span className="font-headline font-bold text-xl text-on-surface block leading-tight">
                SpeakSteps
              </span>
              <span className="font-body text-xs text-on-surface-variant">
                {role === 'Administrator' ? 'Admin Portal' : 'Teacher Portal'}
              </span>
            </div>
          </button>

          {renderNavLinks(false)}
        </div>

        <div className="pt-4 border-t border-outline-variant flex flex-col gap-2">
          <div className="px-3 py-1">
            <p className="font-headline font-semibold text-sm text-on-surface truncate">
              {userName}
            </p>
            <p className="font-body text-xs text-on-surface-variant">{role}</p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-3 px-4 py-2.5 rounded-full text-error hover:bg-error-container font-headline font-bold text-sm transition-colors cursor-pointer"
          >
            <LogOut className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileOpen ? (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation drawer"
        >
          <div
            className="fixed inset-0 bg-on-surface/40"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 w-72 max-w-[85vw] bg-surface-container-lowest border-r border-outline-variant p-6 flex flex-col justify-between min-h-screen shadow-xl">
            <div className="flex flex-col gap-6">
              <div className="flex items-center justify-between">
                <span className="font-headline font-bold text-lg text-on-surface">
                  SpeakSteps {role === 'Administrator' ? 'Admin' : 'Teacher'}
                </span>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close navigation"
                  className="w-10 h-10 rounded-full hover:bg-surface-container-low inline-flex items-center justify-center cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              {renderNavLinks(true)}
            </div>
            <div className="pt-4 border-t border-outline-variant">
              <button
                type="button"
                onClick={onLogout}
                className="w-full flex items-center gap-3 px-4 py-2.5 rounded-full text-error hover:bg-error-container font-headline font-bold text-sm cursor-pointer"
              >
                <LogOut className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span>Logout</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-surface-container-lowest border-b border-outline-variant px-4 md:px-8 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden inline-flex items-center justify-center w-11 h-11 rounded-full bg-surface-container-low text-on-surface shrink-0 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-headline font-bold text-2xl text-on-surface truncate">
                {title}
              </h1>
              {subtitle ? (
                <p className="font-body text-sm text-on-surface-variant truncate">
                  {subtitle}
                </p>
              ) : null}
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {headerAction ? (
              headerAction
            ) : (
              <span className="inline-flex items-center gap-2 text-sm font-semibold text-on-surface-variant">
                {role === 'Administrator' ? (
                  <ShieldCheck className="w-4 h-4 text-primary" aria-hidden="true" />
                ) : (
                  <GraduationCap className="w-4 h-4 text-tertiary" aria-hidden="true" />
                )}
                <span>{role}</span>
              </span>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 md:p-8 flex flex-col gap-6 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}

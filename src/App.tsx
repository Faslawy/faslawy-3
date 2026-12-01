import {useEffect, useState} from 'react';
import {ShieldAlert, LogOut} from 'lucide-react';
import {Navbar, type PublicRoute} from './components/Navbar';
import {Footer} from './components/Footer';
import {OfflineIndicator} from './components/OfflineIndicator';
import {LandingPage} from './pages/LandingPage';
import {LoginPage} from './pages/LoginPage';
import {LegalPage} from './pages/LegalPage';
import {OwnerDashboard} from './pages/OwnerDashboard';
import {TeacherWorkspace} from './pages/TeacherWorkspace';
import {PortalDashboard} from './pages/PortalDashboard';
import {apiFetch, setAuthToken, type AuthUser} from './lib/api';

const APP_BASE_PATH = import.meta.env.BASE_URL.replace(/\/$/, '');

function appPath(pathname: string): string {
  if (!APP_BASE_PATH) return pathname;
  if (pathname === APP_BASE_PATH || pathname === `${APP_BASE_PATH}/`) return '/';
  return pathname.startsWith(`${APP_BASE_PATH}/`)
    ? pathname.slice(APP_BASE_PATH.length)
    : pathname;
}

function getRouteFromPath(pathname: string): PublicRoute {
  pathname = appPath(pathname);
  if (pathname === '/login') return 'login';
  if (pathname === '/login') return 'login';
  if (pathname === '/privacy') return 'privacy';
  if (pathname === '/terms') return 'terms';
  return 'landing';
}

export default function App() {
  const [route, setRoute] = useState<PublicRoute>(() =>
    getRouteFromPath(window.location.pathname),
  );
  const [user, setUser] = useState<AuthUser | null>(null);
  const [hydrating, setHydrating] = useState(true);

  useEffect(() => {
    let active = true;
    apiFetch<{user: AuthUser}>('/api/auth/me')
      .then((res) => {
        if (active) setUser(res.user);
      })
      .catch(() => {
        if (active) setUser(null);
      })
      .finally(() => {
        if (active) setHydrating(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setRoute(getRouteFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleNavigate = (nextRoute: PublicRoute, sectionId?: string) => {
    const routePath = nextRoute === 'landing' ? '/' : `/${nextRoute}`;
    const targetPath = `${APP_BASE_PATH}${routePath}`;
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    setRoute(nextRoute);

    if (nextRoute === 'landing' && sectionId) {
      window.setTimeout(() => {
        const el = document.getElementById(sectionId);
        el?.scrollIntoView({behavior: 'smooth'});
      }, 60);
    } else {
      window.scrollTo({top: 0, behavior: 'smooth'});
    }
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', {method: 'POST'});
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    handleNavigate('landing');
  };

  const handleEndSupportSession = async () => {
    try {
      const res = await apiFetch<{token: string}>('/api/owner/support-session/end', {
        method: 'POST',
      });
      setAuthToken(res.token);
      if (user) {
        setUser({...user, supportSession: null});
      }
    } catch {
      // ignore
    }
  };

  if (hydrating) {
    return (
      <div dir="rtl" className="flex min-h-screen items-center justify-center bg-[#F5F8F6]">
        <div className="rounded-2xl bg-white px-6 py-4 text-sm font-bold text-[#073D32] shadow-xs">
          جارٍ تحميل فصلاوي...
        </div>
      </div>
    );
  }

  // Authenticated Role Routing
  if (user) {
    if (user.role === 'super_admin' && user.supportSession?.active) {
      return (
        <div dir="rtl">
          <div className="sticky top-0 z-50 flex flex-wrap items-center justify-between gap-2 bg-[#D4A63A] px-4 py-2 text-xs font-extrabold text-[#073D32]">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>
                وضع الدعم الفني المؤقت — مساحة: {user.supportSession.centerName} (السبب:{' '}
                {user.supportSession.reason})
              </span>
            </div>
            <button
              type="button"
              onClick={handleEndSupportSession}
              className="inline-flex min-h-[32px] cursor-pointer items-center gap-1 rounded-lg bg-[#073D32] px-3 text-white"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>إنهاء جلسة الدعم والعودة للوحة المالك</span>
            </button>
          </div>
          <TeacherWorkspace user={user} onLogout={handleLogout} />
          <OfflineIndicator />
        </div>
      );
    }

    if (user.role === 'super_admin') {
      return (
        <>
          <OwnerDashboard
            user={user}
            onLogout={handleLogout}
            onStartSupportSession={(nextUser) => setUser(nextUser)}
          />
          <OfflineIndicator />
        </>
      );
    }

    if (user.role === 'teacher_admin' || user.role === 'assistant') {
      return (
        <>
          <TeacherWorkspace user={user} onLogout={handleLogout} />
          <OfflineIndicator />
        </>
      );
    }

    if (user.role === 'guardian' || user.role === 'student') {
      return (
        <>
          <PortalDashboard user={user} onLogout={handleLogout} />
          <OfflineIndicator />
        </>
      );
    }
  }

  // Unauthenticated Public Routes
  return (
    <div dir="rtl" className="flex min-h-screen flex-col bg-[#F5F8F6] text-[#1B2E28]">
      <Navbar currentRoute={route} onNavigate={handleNavigate} />

      <div className="flex-1">
        {route === 'landing' && <LandingPage onNavigate={handleNavigate} />}
        {route === 'login' && (
          <LoginPage
            onNavigate={handleNavigate}
            onAuthenticated={(authUser) => setUser(authUser)}
          />
        )}
        {route === 'privacy' && <LegalPage mode="privacy" onNavigate={handleNavigate} />}
        {route === 'terms' && <LegalPage mode="terms" onNavigate={handleNavigate} />}
      </div>

      <Footer onNavigate={handleNavigate} />
      <OfflineIndicator />
    </div>
  );
}

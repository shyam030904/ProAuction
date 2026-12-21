import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Trophy,
  Users,
  Gavel,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function Layout({ children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  const navItems = [
    { to: '/overview', label: 'Overview', icon: LayoutDashboard },
    { to: '/tournament', label: 'Tournament', icon: Trophy },
    { to: '/team', label: 'Team', icon: Users },
    { to: '/auction', label: 'Auction', icon: Gavel },
  ];

  const handleLogout = () => {
    logout();
    navigate('/', { replace: true });
    setOpen(false);
  };

  const linkClass = ({ isActive }) =>
    `flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
      isActive
        ? 'bg-amber-400 text-slate-950 shadow-sm'
        : 'text-slate-300 hover:bg-white/10 hover:text-white'
    }`;

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7FB]">
      <header className="sticky top-0 z-40 bg-[#0B0F19]/95 backdrop-blur-md text-white border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link to="/overview" className="flex items-center gap-2.5 shrink-0 group">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-300 to-amber-500 text-slate-950 flex items-center justify-center shadow-glow transition-transform group-hover:scale-105">
              <Gavel className="w-5 h-5" />
            </div>
            <div className="leading-tight">
              <p className="font-display font-extrabold tracking-tight text-base">
                Pro<span className="text-amber-400">Auction</span>
              </p>
              <p className="text-[10px] uppercase tracking-[0.14em] text-slate-400 hidden sm:block">
                Live Player Draft
              </p>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-1 bg-white/[0.04] p-1 rounded-2xl border border-white/[0.06]">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink key={item.to} to={item.to} className={linkClass}>
                  <Icon className="w-4 h-4" />
                  {item.label}
                </NavLink>
              );
            })}
          </nav>

          <div className="flex items-center gap-2.5">
            {user && (
              <div className="hidden sm:flex items-center gap-2.5">
                <div className="text-right leading-tight">
                  <p className="text-xs font-semibold text-white">{user.name}</p>
                  {(user.isCaptainLink || user.role === 'owner') && (
                    <p className="text-[10px] uppercase tracking-wider text-amber-400 font-bold">
                      {user.isCaptainLink
                        ? `${user.team?.shortName || 'Team'} Captain`
                        : user.team?.shortName || 'Owner'}
                    </p>
                  )}
                </div>
                <button
                  onClick={handleLogout}
                  className="p-2 rounded-xl bg-white/[0.06] hover:bg-white/15 border border-white/10 text-slate-200 transition"
                  title="Logout"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            )}

            <button
              onClick={() => setOpen((o) => !o)}
              className="md:hidden p-2 rounded-xl bg-white/10 text-slate-100"
              aria-label="Toggle menu"
            >
              {open ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile menu */}
        {open && (
          <div className="md:hidden bg-[#0B0F19] border-t border-white/10 px-4 py-3 space-y-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={() => setOpen(false)}
                  className={linkClass}
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </NavLink>
              );
            })}

            {user && (
              <div className="pt-2.5 mt-2 border-t border-white/10 flex items-center justify-between px-2">
                <div>
                  <p className="text-xs font-semibold text-white">{user.name}</p>
                  {(user.isCaptainLink || user.role === 'owner') && (
                    <p className="text-[10px] uppercase tracking-wider text-amber-400 font-bold">
                      {user.isCaptainLink
                        ? `${user.team?.shortName || 'Team'} Captain`
                        : user.team?.shortName || 'Owner'}
                    </p>
                  )}
                </div>
                <button
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 text-xs font-semibold text-slate-200"
                >
                  <LogOut className="w-3.5 h-3.5" /> Logout
                </button>
              </div>
            )}
          </div>
        )}
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">{children}</main>
    </div>
  );
}

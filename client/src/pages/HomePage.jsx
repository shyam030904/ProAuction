import { Link } from 'react-router-dom';
import { Trophy, BookOpen, FolderKanban, ArrowRight } from 'lucide-react';

export default function HomePage() {
  return (
    <div className="py-8 sm:py-12">
      <div className="grid md:grid-cols-3 gap-6 max-w-5xl mx-auto">
        <Link
          to="/tournament"
          className="group bg-[#0B1220] text-white rounded-3xl border border-white/10 p-8 shadow-elevated hover:-translate-y-1 transition-all flex flex-col justify-between min-h-[240px]"
        >
          <div className="w-12 h-12 rounded-2xl bg-[#F5B301] text-[#0B1220] flex items-center justify-center mb-6">
            <Trophy className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight">
              Create Tournament
            </h1>
            <p className="text-slate-300 text-sm mt-2">
              Set up your tournament, players, teams, and auction rules.
            </p>
          </div>
          <div className="mt-6 inline-flex items-center gap-2 text-sm font-bold text-[#F5B301] group-hover:gap-3 transition-all">
            Go to Tournament <ArrowRight className="w-4 h-4" />
          </div>
        </Link>

        <Link
          to="/my-tournaments"
          className="group bg-card-surface rounded-3xl p-8 hover:shadow-elevated hover:-translate-y-1 transition-all flex flex-col justify-between min-h-[240px]"
        >
          <div className="w-12 h-12 rounded-2xl bg-[#0B1220] text-[#F5B301] flex items-center justify-center mb-6">
            <FolderKanban className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-2xl font-extrabold text-[#0B1220] tracking-tight">
              My Tournaments
            </h2>
            <p className="text-slate-600 text-sm mt-2">
              View all your tournaments, switch active, or remove old ones.
            </p>
          </div>
          <div className="mt-6 inline-flex items-center gap-2 text-sm font-bold text-[#0B1220] group-hover:gap-3 transition-all">
            Open My Tournaments <ArrowRight className="w-4 h-4 text-[#F5B301]" />
          </div>
        </Link>

        <Link
          to="/how-it-works"
          className="group bg-card-surface rounded-3xl p-8 hover:shadow-elevated hover:-translate-y-1 transition-all flex flex-col justify-between min-h-[240px]"
        >
          <div className="w-12 h-12 rounded-2xl bg-[#0B1220] text-[#F5B301] flex items-center justify-center mb-6">
            <BookOpen className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-2xl font-extrabold text-[#0B1220] tracking-tight">
              How it works
            </h2>
            <p className="text-slate-600 text-sm mt-2">
              Follow the 5 simple steps to run your live player auction.
            </p>
          </div>
          <div className="mt-6 inline-flex items-center gap-2 text-sm font-bold text-[#0B1220] group-hover:gap-3 transition-all">
            View 5-step guide <ArrowRight className="w-4 h-4 text-[#F5B301]" />
          </div>
        </Link>
      </div>
    </div>
  );
}

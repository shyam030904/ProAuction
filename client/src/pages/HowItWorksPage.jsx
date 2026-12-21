import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

const STEPS = [
  {
    number: 1,
    title: 'Sign in with Google',
    description: 'Access your organizer dashboard securely with your account.',
  },
  {
    number: 2,
    title: 'Create your tournament',
    description: 'Set up your sport, players, captains, and team purse.',
  },
  {
    number: 3,
    title: 'Add captains and players',
    description: 'Add captains and players (manually or by sharing a registration link).',
  },
  {
    number: 4,
    title: 'Run the live auction',
    description: 'Base price 2000, bids go up in steps, and purse safety applies automatically.',
  },
  {
    number: 5,
    title: 'Download your team cards',
    description: 'Export and download your final team cards as images.',
  },
];

export default function HowItWorksPage() {
  return (
    <div className="max-w-3xl mx-auto py-4 space-y-6">
      <Link
        to="/overview"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-[#0B1220]"
      >
        <ArrowLeft className="w-4 h-4" /> Back to Overview
      </Link>

      <div className="bg-[#0B1220] text-white rounded-3xl p-7 sm:p-9 shadow-elevated">
        <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#F5B301]">
          Step-by-step Guide
        </p>
        <h1 className="text-3xl font-extrabold tracking-tight mt-1">How it works</h1>
        <p className="text-sm text-slate-300 mt-1.5">
          Five steps to set up and run your live tournament auction.
        </p>
      </div>

      <div className="space-y-3.5">
        {STEPS.map((step) => (
          <div
            key={step.number}
            className="bg-card-surface p-5 sm:p-6 flex items-start gap-4"
          >
            <div className="w-10 h-10 rounded-xl bg-[#0B1220] text-[#F5B301] font-extrabold text-base flex items-center justify-center shrink-0">
              {step.number}
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-[#0B1220]">{step.title}</h2>
              <p className="text-sm text-slate-600 mt-0.5">{step.description}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

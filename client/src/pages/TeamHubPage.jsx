import { useState } from 'react';
import { Users, Settings } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import TeamsPage from './TeamsPage';
import AdminTeamsPage from './admin/AdminTeamsPage';

export default function TeamHubPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [activeTab, setActiveTab] = useState('roster');

  if (!isAdmin) {
    return <TeamsPage />;
  }

  const tabs = [
    { id: 'roster', label: 'All Teams', icon: Users },
    { id: 'manage', label: 'Manage Teams & Invites', icon: Settings },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-2xl border border-slate-200 p-2 shadow-soft">
        <div className="flex flex-wrap gap-1.5">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition ${
                  active
                    ? 'bg-[#0B0F19] text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className={`w-4 h-4 ${active ? 'text-amber-400' : ''}`} />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {activeTab === 'roster' && <TeamsPage />}
      {activeTab === 'manage' && <AdminTeamsPage />}
    </div>
  );
}

export function formatCurrency(amount) {
  const num = Number(amount) || 0;
  return new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 0,
  }).format(num);
}

export function formatMoney(amount) {
  return `₹${formatCurrency(amount)}`;
}

export function formatDate(dateStr) {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatTime(dateStr) {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function getInitials(name = '') {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('') || '?';
}

export const ROLE_BADGE_CLASSES = {
  Batsman: 'bg-blue-100 text-blue-800 border-blue-200',
  Bowler: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  'All-rounder': 'bg-purple-100 text-purple-800 border-purple-200',
  Wicketkeeper: 'bg-amber-100 text-amber-800 border-amber-200',
};

export const STATUS_BADGE_CLASSES = {
  registered: 'bg-slate-100 text-slate-700 border-slate-200',
  approved: 'bg-sky-100 text-sky-800 border-sky-200',
  'in-auction': 'bg-amber-100 text-amber-900 border-amber-300',
  sold: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  unsold: 'bg-rose-100 text-rose-800 border-rose-200',
};

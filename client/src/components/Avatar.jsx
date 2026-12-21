import { getMediaUrl } from '../api/client';
import { getInitials } from '../utils/format';

export default function Avatar({ src, name, size = 'md', color = '#0f172a', className = '' }) {
  const sizeClass =
    size === 'xs'
      ? 'w-7 h-7 text-xs'
      : size === 'sm'
      ? 'w-9 h-9 text-xs'
      : size === 'md'
      ? 'w-12 h-12 text-sm'
      : size === 'lg'
      ? 'w-20 h-20 text-xl'
      : size === 'xl'
      ? 'w-32 h-32 text-3xl'
      : 'w-44 h-44 text-5xl';

  if (src) {
    return (
      <img
        src={getMediaUrl(src)}
        alt={name}
        className={`${sizeClass} rounded-xl object-cover border border-slate-200 bg-slate-100 shrink-0 ${className}`}
      />
    );
  }

  return (
    <div
      style={{ backgroundColor: color }}
      className={`${sizeClass} rounded-xl text-white font-bold flex items-center justify-center shrink-0 select-none ${className}`}
    >
      {getInitials(name)}
    </div>
  );
}

import { useState } from 'react';
import { Layers } from 'lucide-react';
import { apiUrl } from '../lib/api';
import { AppImageKey, IMAGE_MAP } from '../types/models';

interface StudioMediaProps {
  src?: string;
  imageKey?: AppImageKey;
  alt: string;
  title?: string;
  className?: string;
  lazy?: boolean;
}

function isSafeMediaUrl(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return (
    trimmed.startsWith('/api/media/') ||
    trimmed.startsWith('/src/assets/images/') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://')
  );
}

export function StudioMedia({
  src,
  imageKey = 'obsidian',
  alt,
  title,
  className = '',
  lazy = true,
}: StudioMediaProps) {
  const [failed, setFailed] = useState(false);
  const trimmedSrc = src?.trim() || '';
  const resolvedSrc = isSafeMediaUrl(trimmedSrc)
    ? trimmedSrc.startsWith('/api/media/')
      ? apiUrl(trimmedSrc)
      : trimmedSrc
    : IMAGE_MAP[imageKey] || IMAGE_MAP.obsidian;

  if (failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-slate-900 via-[#0B101B] to-blue-950/50 text-slate-400 p-6 ${className}`}
        role="img"
        aria-label={alt}
      >
        <Layers className="w-8 h-8 text-blue-400/70 mb-2" aria-hidden="true" />
        <span className="font-display text-xs font-medium text-slate-300 text-center">
          {title || 'LT APPS'}
        </span>
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      loading={lazy ? 'lazy' : 'eager'}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

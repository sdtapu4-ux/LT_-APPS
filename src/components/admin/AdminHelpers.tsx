import { Archive, CheckCircle2, Clock, Slash } from 'lucide-react';
import { Timestamp } from 'firebase/firestore';
import { apiUrl } from '../../lib/api';
import { AppStatus, InquiryStatus, VersionStatus } from '../../types/models';

export function toDate(val: unknown): Date | null {
  if (val instanceof Timestamp) return val.toDate();
  if (val instanceof Date) return val;
  return null;
}

export function formatShortDate(date?: Date | null): string {
  if (!date) return '—';
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatDateTime(date?: Date | null): string {
  if (!date) return '—';
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function StatusLabel({
  status,
}: {
  status: AppStatus | VersionStatus | InquiryStatus;
}) {
  if (status === 'published' || status === 'active' || status === 'reviewed') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-300">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="capitalize">{status}</span>
      </span>
    );
  }
  if (status === 'draft' || status === 'new' || status === 'scheduled') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-300">
        <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="capitalize">{status}</span>
      </span>
    );
  }
  if (status === 'disabled') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-300">
        <Slash className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="capitalize">{status}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400">
      <Archive className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span className="capitalize">{status}</span>
    </span>
  );
}

export interface UploadHandle {
  promise: Promise<Record<string, unknown>>;
  cancel: () => void;
}

export function uploadFileWithProgress(
  url: string,
  fieldName: string,
  file: File,
  token: string,
  onProgress: (percent: number) => void
): UploadHandle {
  const xhr = new XMLHttpRequest();

  const promise = new Promise<Record<string, unknown>>((resolve, reject) => {
    const formData = new FormData();
    formData.append(fieldName, file);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(parsed);
        } else {
          reject(new Error(parsed.error || `Upload failed (${xhr.status})`));
        }
      } catch {
        reject(new Error(`Upload failed (${xhr.status})`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during file upload.'));
    xhr.onabort = () => reject(new Error('Upload cancelled.'));

    xhr.open('POST', apiUrl(url), true);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('X-LT-Client', 'lt-apps-web');
    xhr.send(formData);
  });

  return {
    promise,
    cancel: () => xhr.abort(),
  };
}

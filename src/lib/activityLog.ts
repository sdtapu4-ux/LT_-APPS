import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { User } from 'firebase/auth';
import { db } from './firebase';
import { apiUrl } from './api';
import { createDocId } from '../types/models';

export async function logAdminActivity(
  user: User,
  params: {
    action: string;
    targetType: string;
    targetId: string;
    summary: string;
  }
): Promise<void> {
  if (!user.email) return;
  const logId = createDocId('act');

  const firestoreWrite = setDoc(doc(db, 'admin_activity', logId), {
    action: params.action.slice(0, 80),
    targetType: params.targetType.slice(0, 40),
    targetId: params.targetId.slice(0, 128),
    summary: params.summary.slice(0, 300),
    actorUid: user.uid,
    actorEmail: user.email,
    createdAt: serverTimestamp(),
  }).catch((err) => {
    console.warn('Firestore activity log write skipped:', err);
  });

  const serverWrite = user
    .getIdToken()
    .then((token) =>
      fetch(apiUrl('/api/admin/audit'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-LT-Client': 'lt-apps-web',
        },
        body: JSON.stringify({
          action: params.action.slice(0, 80),
          targetType: params.targetType.slice(0, 40),
          targetId: params.targetId.slice(0, 128),
          summary: params.summary.slice(0, 300),
        }),
      })
    )
    .catch(() => {});

  await Promise.all([firestoreWrite, serverWrite]);
}

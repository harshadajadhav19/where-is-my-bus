import fs from 'fs';
import path from 'path';
import { dataStore } from '../db/store';

let firebaseAdminApp: any = null;
let initAttempted = false;

function getFirebaseMessaging() {
  if (initAttempted) {
    return firebaseAdminApp ? firebaseAdminApp.messaging() : null;
  }
  initAttempted = true;

  const keyPath =
    process.env.FIREBASE_SERVICE_ACCOUNT_PATH ||
    path.join(__dirname, '../../serviceAccountKey.json');

  if (!fs.existsSync(keyPath)) {
    return null;
  }

  try {
    // Dynamic require so backend runs seamlessly even before firebase-admin is installed
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const admin = require('firebase-admin');
    const serviceAccount = JSON.parse(fs.readFileSync(keyPath, 'utf8'));
    if (!admin.apps || admin.apps.length === 0) {
      firebaseAdminApp = admin.initializeApp({
        credential: admin.credential.cert(serviceAccount)
      });
    } else {
      firebaseAdminApp = admin.apps[0];
    }
    console.log('✅ [FCM] Firebase Cloud Messaging initialized.');
    return firebaseAdminApp.messaging();
  } catch (err: any) {
    console.warn('ℹ️ [FCM] Firebase Admin not active:', err?.message || err);
    return null;
  }
}

export async function sendFcmToUser(
  userId: number,
  title: string,
  body: string,
  data: Record<string, string> = {}
): Promise<void> {
  const messaging = getFirebaseMessaging();
  if (!messaging) return;

  const tokens = dataStore.fcmTokens
    .filter(t => t.user_id === userId && t.token)
    .map(t => t.token);

  if (tokens.length === 0) return;

  try {
    await messaging.sendEachForMulticast({
      tokens,
      notification: { title, body },
      data
    });
  } catch (err: any) {
    console.warn('⚠️ [FCM] Failed to send push notification:', err?.message || err);
  }
}

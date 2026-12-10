import { pool } from './db.js';

export async function sendExpoPushNotification(pushToken, { title, body, data }) {
  if (!pushToken) return;

  const response = await fetch('https://exp.host/--/api/v2/push/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      to: pushToken,
      sound: 'default',
      title,
      body,
      data,
    }),
  });

  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(`Expo Push returned invalid JSON (HTTP ${response.status}).`);
  }

  if (!response.ok) {
    throw new Error(`Expo Push returned HTTP ${response.status}.`);
  }

  const ticket = Array.isArray(result.data) ? result.data[0] : null;
  if (ticket?.status === 'error') {
    const errorCode = ticket.details?.error;
    if (errorCode === 'DeviceNotRegistered') {
      await pool.query('UPDATE users SET push_token = NULL WHERE push_token = $1', [pushToken]);
    }
    throw new Error(ticket.message || 'Expo Push rejected the notification.');
  }

  return ticket;
}

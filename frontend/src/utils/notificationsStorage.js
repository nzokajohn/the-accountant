// Utility to manage persistently cleared notifications per user

export const getClearedNotificationIds = (username) => {
  try {
    const key = `cleared_notifications_${username || 'default'}`;
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    console.warn('Error reading cleared notifications:', e);
    return [];
  }
};

export const clearNotificationIds = (username, idsToClear) => {
  try {
    const key = `cleared_notifications_${username || 'default'}`;
    const existing = getClearedNotificationIds(username);
    const updated = Array.from(new Set([...existing, ...idsToClear]));
    localStorage.setItem(key, JSON.stringify(updated));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('notifications-cleared-sync', { detail: { username, updated } }));
    }
    return updated;
  } catch (e) {
    console.warn('Error saving cleared notifications:', e);
    return [];
  }
};

export const resetClearedNotificationIds = (username) => {
  try {
    const key = `cleared_notifications_${username || 'default'}`;
    localStorage.removeItem(key);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('notifications-cleared-sync', { detail: { username, updated: [] } }));
    }
  } catch (e) {
    console.warn('Error resetting cleared notifications:', e);
  }
};

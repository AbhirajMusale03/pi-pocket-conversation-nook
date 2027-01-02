import { useEffect } from 'react';
import { toast } from 'sonner';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { localDay, reminderDue, REMINDER_TEXT } from '@/lib/pi/reminders';
import { getSettings, updateSettings, useSettings } from '@/lib/pi/storage';

/** Last day a reminder was delivered on this device, so a reload can never repeat it. */
const LAST_REMINDER_KEY = 'pi.reminder.last-day.v1';
type NativeBridge = { setDailyReminder?: (enabled: boolean, time: string) => void };

function nativeBridge(): NativeBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { PiAndroid?: NativeBridge }).PiAndroid;
}

export function ReminderClock() {
  const settings = useSettings();
  useEffect(() => {
    // The Android shell schedules the closed-app notification from these same settings.
    nativeBridge()?.setDailyReminder?.(settings.reminders, settings.reminderTime);
    if (!settings.reminders) return;
    let shownDay = '';
    const check = async () => {
      const s = getSettings();
      const now = new Date();
      const day = localDay(now);
      if (shownDay === day) return;
      let storedDay = '';
      try { storedDay = window.localStorage.getItem(LAST_REMINDER_KEY) ?? ''; } catch { /* keep the in-memory guard */ }
      if (storedDay === day || !reminderDue(now, s.reminderTime, s.reminderDay)) return;
      shownDay = day;
      try { window.localStorage.setItem(LAST_REMINDER_KEY, day); } catch { /* guard above still stops repeats */ }
      try { updateSettings({ reminderDay: day }); } catch { /* guard above still stops repeats */ }
      // While the app is open, show one soft in-app message. Never a system notification.
      if (document.visibilityState === 'visible') {
        toast(REMINDER_TEXT, { duration: 15000 });
        return;
      }
      if ('Notification' in window && Notification.permission === 'granted') {
        try {
          const registration = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
          if (registration) await registration.showNotification('A warm moment with Pi', { body: REMINDER_TEXT, icon: '/icons/pi-192.png', tag: `pi-reminder-${day}`, data: { url: '/' } });
          else new Notification('A warm moment with Pi', { body: REMINDER_TEXT, icon: '/icons/pi-192.png', tag: `pi-reminder-${day}` });
          return;
        } catch { /* fall through to the in-app reminder */ }
      }
      toast(REMINDER_TEXT, { duration: 15000 });
    };
    void check();
    const timer = window.setInterval(() => void check(), 15000);
    const visible = () => { if (document.visibilityState === 'visible') void check(); };
    document.addEventListener('visibilitychange', visible);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', visible); };
  }, [settings.reminders, settings.reminderTime]);
  return null;
}
export function DailyReminders() {
  const s = useSettings();
  return <div className="space-y-3"><label className="flex items-center justify-between gap-3 text-sm">Daily Warm Reminders<Switch aria-label="Daily Warm Reminders" checked={s.reminders} onCheckedChange={async enabled => {
    if (enabled && 'Notification' in window) { try { await Notification.requestPermission(); } catch { /* in-app reminder stays available */ } }
    updateSettings({ reminders: enabled });
  }}/></label><Input aria-label="Daily reminder time" type="time" value={s.reminderTime} onChange={e => updateSettings({ reminderTime: e.target.value })}/><p className="text-xs text-muted-foreground">On the Android app, Pi sends one warm reminder a day even when the app is closed. Tap it to open the chat. While Pi is open, the reminder shows once inside the app.</p></div>;
}

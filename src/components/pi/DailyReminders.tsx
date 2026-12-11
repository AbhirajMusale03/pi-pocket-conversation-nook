import { useEffect } from 'react';
import { toast } from 'sonner';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { localDay, reminderDue, REMINDER_TEXT } from '@/lib/pi/reminders';
import { getSettings, updateSettings, useSettings } from '@/lib/pi/storage';
export function ReminderClock() {
  const settings = useSettings();
  useEffect(() => {
    if (!settings.reminders) return;
    const check = async () => { const s = getSettings(); const now = new Date(); if (!reminderDue(now, s.reminderTime, s.reminderDay)) return;
      updateSettings({ reminderDay: localDay(now) });
      if ('Notification' in window && Notification.permission === 'granted') {
        try {
          const registration = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
          if (registration) await registration.showNotification('A warm moment with Pi', { body: REMINDER_TEXT, icon: '/icons/pi-icon.svg', tag: `pi-reminder-${localDay(now)}` });
          else new Notification('A warm moment with Pi', { body: REMINDER_TEXT, icon: '/icons/pi-icon.svg' });
          return;
        } catch { /* Android requires a registered worker; preserve the open-app reminder. */ }
      }
      toast(REMINDER_TEXT, { duration: 15000 });
    };
    void check(); const timer = window.setInterval(() => void check(), 15000);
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
  }}/></label><Input aria-label="Daily reminder time" type="time" value={s.reminderTime} onChange={e => updateSettings({ reminderTime: e.target.value })}/><p className="text-xs text-muted-foreground">Reminders currently arrive while Pi is open. Delivery with Pi closed needs a connected push service.</p></div>;
}

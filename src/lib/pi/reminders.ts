export const REMINDER_TEXT = "Hey brother, if you're ever feeling low or want to lighten your heart, come talk to me anytime. I'm right here with you. 🧸💖✨";
export function reminderDue(now: Date, time: string, lastDay: string) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return false;
  const day = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return lastDay !== day && clock === time;
}
export function localDay(now: Date) { return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`; }

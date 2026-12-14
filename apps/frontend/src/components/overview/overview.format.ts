import dayjs from 'dayjs';

// "Today, 23:35", "Tomorrow, 09:00", "14 Dec, 09:00" (24 h, no seconds)
export const formatNextPost = (
  iso: string,
  t: (key: string, fallback: string) => string,
  now: Date = new Date()
) => {
  const d = dayjs(iso);
  const time = d.format('HH:mm');
  if (d.isSame(now, 'day')) {
    return `${t('overview_today', 'Today')}, ${time}`;
  }
  if (d.isSame(dayjs(now).add(1, 'day'), 'day')) {
    return `${t('overview_tomorrow', 'Tomorrow')}, ${time}`;
  }
  return `${d.format('D MMM')}, ${time}`;
};

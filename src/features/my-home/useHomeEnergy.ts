import { useEffect, useMemo, useState } from 'react';
import { adaptEnergy, type Reading } from './energy';

export function useHomeEnergy(reading?: Reading) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!reading) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 10000);
    return () => clearInterval(timer);
  }, [reading]);
  return useMemo(() => adaptEnergy(reading, now), [reading, now]);
}

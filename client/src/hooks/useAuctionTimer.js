import { useEffect, useState } from 'react';

/**
 * Smooth client-side countdown synced to server's `endsAt` ISO timestamp.
 * Adjusts for clock drift using `serverTime` from the last snapshot.
 */
export function useAuctionTimer(timerEndsAt, status, remainingMsOnPause, serverTime) {
  const [secondsLeft, setSecondsLeft] = useState(0);

  useEffect(() => {
    if (status === 'paused') {
      setSecondsLeft(Math.max(0, Math.ceil((remainingMsOnPause || 0) / 1000)));
      return;
    }
    const isActive = status === 'running' || status === 'live';
    if (!timerEndsAt || !isActive) {
      setSecondsLeft(0);
      return;
    }

    const serverOffset = serverTime ? new Date(serverTime).getTime() - Date.now() : 0;
    const endMs = new Date(timerEndsAt).getTime();

    const tick = () => {
      const nowAdjusted = Date.now() + serverOffset;
      const diff = Math.max(0, endMs - nowAdjusted);
      setSecondsLeft(Math.ceil(diff / 1000));
    };

    tick();
    const id = setInterval(tick, 150);
    return () => clearInterval(id);
  }, [timerEndsAt, status, remainingMsOnPause, serverTime]);

  return secondsLeft;
}

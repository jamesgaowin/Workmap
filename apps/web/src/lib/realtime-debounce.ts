import { useCallback, useEffect, useRef } from 'react';

/** Batches rapid Realtime events into a single callback (avoids reload storms). */
export function useRealtimeDebouncedFn(fn: () => void, debounceMs: number): () => void {
  const fnRef = useRef(fn);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    fnRef.current = fn;
  }, [fn]);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  return useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      fnRef.current();
    }, debounceMs);
  }, [debounceMs]);
}

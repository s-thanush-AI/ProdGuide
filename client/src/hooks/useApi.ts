import { useEffect, useState } from 'react';
import { apiGet } from '@/lib/api';

export function useApi<T>(path: string | null, deps: any[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!path) { setLoading(false); return; }
    let active = true;
    setLoading(true);
    setError(null);
    apiGet<T>(path)
      .then(res => { if (active) setData(res); })
      .catch(e => { if (active) setError(e.message || 'Failed to load data'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, reloadKey, ...deps]);

  return { data, loading, error, reload: () => setReloadKey(k => k + 1) };
}

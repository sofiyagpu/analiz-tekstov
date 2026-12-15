import { useCallback, useRef, useState } from 'react';

export function useToast() {
  const [toast, setToast] = useState(null);
  const timer = useRef();
  const show = useCallback((text, tone = 'ok') => {
    clearTimeout(timer.current);
    setToast({ text, tone });
    timer.current = setTimeout(() => setToast(null), 3500);
  }, []);
  const node = toast && (
    <div className={`toast toast-${toast.tone}`} role="status">
      {toast.text}
    </div>
  );
  return [node, show];
}

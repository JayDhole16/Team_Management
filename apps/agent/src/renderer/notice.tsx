import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { BlockNotice } from '../shared/ipc-contract';
import './styles.css';

/**
 * Restricted mode tells the employee what happens (PRD A-6, A-7): an app not on the list is
 * about to close, or a website was refused. Plain text from the main process, never HTML.
 */
function NoticeWindow() {
  const [notice, setNotice] = useState<BlockNotice | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    void window.agentNotice.get().then(setNotice);
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  if (!notice) return null;
  const left =
    notice.closesAt === null ? null : Math.max(0, Math.ceil((notice.closesAt - now) / 1000));
  return (
    <div className="flex h-screen flex-col justify-center gap-1 border-2 border-amber-500 p-3 text-sm">
      <p className="font-semibold break-words">{notice.title}</p>
      <p className="text-xs break-words text-gray-700">{notice.body}</p>
      {left !== null && (
        <p className="text-xs font-medium text-amber-800" role="timer">
          {left > 0 ? `Closes in ${left} s` : 'Closing…'}
        </p>
      )}
    </div>
  );
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<NoticeWindow />);

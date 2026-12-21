import { useEffect, type RefObject } from 'react';
import { useBlocker } from 'react-router';

/** Asks before the page is left (link, Back or closing the tab) while something is unsaved. */
export function useLeaveWarning(
  unsaved: boolean,
  question: string,
  /** Set to true just before leaving on purpose, e.g. after a save. */
  leavingOnPurpose?: RefObject<boolean>,
) {
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);
  const blocker = useBlocker(() => unsaved && !leavingOnPurpose?.current);
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm(question)) blocker.proceed();
    else blocker.reset();
  }, [blocker, question]);
}

import { SoundPanel } from '../../../components/AlertViews';
import { LiveBoard } from '../../../components/LiveBoard';
import { TeamSubNav, useTeamLive, useTeamOpenAlertCount } from '../../../components/TeamViews';
import { EmptyState, PageHeader } from '../../../components/ui';

/** Phase 13: the live board of a sub-admin's departments (the server sends only those). */
export function TeamLivePage() {
  const live = useTeamLive();
  const open = useTeamOpenAlertCount(true).data?.count;
  return (
    <div className="space-y-4">
      <PageHeader title="Team live" />
      <TeamSubNav openAlerts={open} />
      <LiveBoard
        live={live}
        cardHref={(userId) => `/me/team/members/${userId}`}
        empty={
          <EmptyState title="Nobody in your departments yet">
            Team members appear here when their job role is in one of your departments.
          </EmptyState>
        }
      >
        <SoundPanel team />
      </LiveBoard>
    </div>
  );
}

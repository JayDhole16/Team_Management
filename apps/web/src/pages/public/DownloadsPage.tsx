import type { DownloadFile } from '@lk/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { fetchDownloads } from '../../api/downloads';
import { Button, Card, EmptyState, ErrorBox, Notice, Spinner } from '../../components/ui';

function formatSize(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(0)} MB`;
}

const ARCH_LABEL: Record<DownloadFile['arch'], string> = {
  arm64: 'Apple silicon (M1 and newer)',
  x64: 'Intel',
};

/** One-line command with a Copy button (selects the text when the clipboard is not allowed). */
function Command({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  async function copy(event: React.MouseEvent<HTMLButtonElement>) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      const code = event.currentTarget.parentElement?.querySelector('code');
      if (code) window.getSelection()?.selectAllChildren(code);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <code className="min-w-0 flex-1 break-all rounded-lg bg-gray-900 px-3 py-2 font-mono text-sm text-gray-100">
        {text}
      </code>
      <Button variant="secondary" onClick={(e) => void copy(e)}>
        {copied ? 'Copied' : 'Copy'}
      </Button>
    </div>
  );
}

function FileLink({ file, label }: { file: DownloadFile; label: string }) {
  return (
    <li className="space-y-0.5">
      <a
        className="font-medium text-blue-800 underline"
        href={`/downloads/files/${encodeURIComponent(file.name)}`}
        download
      >
        {label}
      </a>
      <span className="text-sm text-gray-600"> · {formatSize(file.size)}</span>
      <p className="break-all font-mono text-xs text-gray-500">SHA-256 {file.sha256}</p>
    </li>
  );
}

/**
 * Public page (no login): where employees and the owner get the desktop agent (ARCHITECTURE
 * sections 11 and 13). Linked from the registration success step, Profile and the owner's menu.
 */
export function DownloadsPage() {
  const query = useQuery({ queryKey: ['downloads'], queryFn: fetchDownloads });
  const origin = window.location.origin;
  const files = query.data?.files ?? [];
  const windows = files.filter((f) => f.platform === 'windows');
  const macs = files.filter((f) => f.platform === 'mac');
  const version = files[0]?.version;

  return (
    <main className="min-h-screen bg-gray-100 px-4 py-8 text-gray-900">
      <div className="mx-auto max-w-2xl space-y-4">
        <div>
          <h1 className="text-xl font-semibold">Leaders Key desktop agent</h1>
          <p className="text-sm text-gray-600">
            Install it on the computer you work on, then sign in with your Leaders Key email and
            password.{version ? ` Version ${version}.` : ''}
          </p>
        </div>

        <Notice>
          Field workers do not need the agent: open this website on your phone, log in and add it to
          your home screen. A company MacBook comes with the agent already installed.
        </Notice>

        {query.isPending && <Spinner label="Loading…" />}
        {query.error && <ErrorBox error={query.error} />}

        {query.data && files.length === 0 && (
          <EmptyState title="The agent is not published yet">
            Ask the owner; it will appear here when it is ready.
          </EmptyState>
        )}

        {windows.length > 0 && (
          <Card className="space-y-3">
            <h2 className="text-lg font-semibold">Windows</h2>
            {query.data?.installScripts && (
              <div className="space-y-2">
                <p className="text-sm">
                  <strong>Easiest:</strong> open <strong>PowerShell</strong> (Start menu, type
                  PowerShell), paste this line and press Enter. No administrator rights needed.
                </p>
                <Command text={`irm ${origin}/install-win.ps1 | iex`} />
              </div>
            )}
            <div className="space-y-1 text-sm">
              <p>Or download the installer and open it:</p>
              <ul className="space-y-2">
                {windows.map((f) => (
                  <FileLink key={f.name} file={f} label="Windows installer (.exe)" />
                ))}
              </ul>
              <p className="text-gray-600">
                If Windows says &quot;Windows protected your PC&quot;, click <em>More info</em>,
                then <em>Run anyway</em>. The installer is not signed with a paid certificate.
              </p>
            </div>
          </Card>
        )}

        {macs.length > 0 && (
          <Card className="space-y-3">
            <h2 className="text-lg font-semibold">Mac</h2>
            {query.data?.installScripts && (
              <div className="space-y-2">
                <p className="text-sm">
                  <strong>Easiest:</strong> open <strong>Terminal</strong> (Spotlight, type
                  Terminal), paste this line and press Enter. It picks the right version for your
                  Mac and may ask for your Mac password.
                </p>
                <Command text={`curl -fsSL ${origin}/install-mac.sh | bash`} />
              </div>
            )}
            <div className="space-y-1 text-sm">
              <p>Or download the disk image, open it and drag the app to Applications:</p>
              <ul className="space-y-2">
                {macs
                  .filter((f) => f.kind === 'dmg')
                  .map((f) => (
                    <FileLink key={f.name} file={f} label={`Mac, ${ARCH_LABEL[f.arch]} (.dmg)`} />
                  ))}
              </ul>
              <p className="text-gray-600">
                Not sure which Mac you have? Apple menu &gt; About This Mac: &quot;Chip Apple
                M…&quot; is Apple silicon, &quot;Processor Intel&quot; is Intel.
              </p>
              <p className="text-gray-600">
                A downloaded copy may say it &quot;cannot be opened&quot;. Then open System Settings
                &gt; Privacy &amp; Security and click <em>Open Anyway</em>, or run{' '}
                <code className="rounded bg-gray-100 px-1">
                  xattr -cr &quot;/Applications/Leaders Key Agent.app&quot;
                </code>{' '}
                in Terminal.
              </p>
            </div>
          </Card>
        )}

        <Card className="space-y-2 text-sm">
          <h2 className="text-lg font-semibold">After installing</h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>Read and accept the terms, then sign in.</li>
            <li>
              Allow the camera when your computer asks: the agent checks every few minutes that you
              are at your desk. Nothing is recorded or saved.
            </li>
            <li>The agent opens by itself when the computer starts. Press Start day to begin.</li>
          </ul>
        </Card>

        <p className="text-center text-sm">
          <Link className="text-blue-800 underline" to="/">
            Back to Leaders Key
          </Link>
        </p>
      </div>
    </main>
  );
}

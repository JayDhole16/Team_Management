import { CodeInputSchema, INVALID_CODE_MESSAGE } from '@lk/shared';
import { useState, type FormEvent } from 'react';
import { ApiError } from '../../api/errors';
import { uploadFaceRescan } from '../../api/face';
import { authSession } from '../../auth/session';
import { FaceCapture, type FaceCaptureResult } from '../../components/FaceCapture';
import { Button, Card, ErrorBox, Field, Notice, Spinner } from '../../components/ui';

type Step = 'closed' | 'code' | 'scan' | 'sending' | 'done';

/**
 * "Enter a face re-scan code" (SCREENS Profile, ONBOARDING_FLOW section 5): the owner gives a
 * FACE_RESCAN code, the employee scans again, and the old template and photo are replaced.
 */
export function FaceRescanCard() {
  const [step, setStep] = useState<Step>('closed');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Kept in memory only, so a mistyped code does not mean scanning again.
  const [face, setFace] = useState<FaceCaptureResult | null>(null);
  const [attempt, setAttempt] = useState(0);

  function onCode(e: FormEvent) {
    e.preventDefault();
    if (!CodeInputSchema.safeParse(code).success) {
      setCodeError(INVALID_CODE_MESSAGE);
      return;
    }
    setCodeError(null);
    setError(null);
    if (face) void send(face);
    else setStep('scan');
  }

  async function send(result: FaceCaptureResult) {
    setFace(result);
    setStep('sending');
    try {
      await uploadFaceRescan({
        code,
        template: result.template,
        profilePhoto: result.profilePhoto,
      });
      setFace(null);
      setCode('');
      setStep('done');
      // Reload "Face scan: Enrolled" in the profile.
      void authSession.refresh();
    } catch (err) {
      setAttempt((n) => n + 1);
      const e = err instanceof ApiError ? err : null;
      if (e?.code === 'INVALID_CODE') {
        setCodeError(INVALID_CODE_MESSAGE);
        setStep('code');
      } else if (e?.code === 'FACE_REJECTED') {
        setFace(null);
        setError(e.message);
        setStep('closed');
      } else if (e?.code === 'FACE_MODEL_OUTDATED' || e?.code === 'BAD_PHOTO') {
        setFace(null);
        setError(e.message);
        setStep('scan');
      } else {
        setError(e?.message ?? 'Something went wrong. Try again.');
        setStep('code');
      }
    }
  }

  return (
    <Card className="space-y-3">
      <h2 className="text-base font-semibold text-gray-900">Face re-scan</h2>
      {step === 'closed' && (
        <>
          <p className="text-sm text-gray-700">
            If the desktop agent keeps saying it does not recognise you (new glasses, a new camera,
            a new look), ask the owner for a face re-scan code.
          </p>
          <ErrorBox error={error} />
          <Button variant="secondary" onClick={() => setStep('code')}>
            Enter a face re-scan code
          </Button>
        </>
      )}
      {step === 'code' && (
        <form onSubmit={onCode} className="space-y-3">
          <Field
            label="Re-scan code from the owner"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="XXXX-XXXX"
            autoComplete="off"
            autoCapitalize="characters"
            error={codeError ?? undefined}
          />
          <ErrorBox error={error} />
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => setStep('closed')}>
              Cancel
            </Button>
            <Button type="submit">{face ? 'Send' : 'Continue'}</Button>
          </div>
        </form>
      )}
      {step === 'scan' && (
        <>
          <ErrorBox error={error} />
          {/* A new key after every refusal starts a fresh scan (camera off in between). */}
          <FaceCapture key={attempt} onDone={(result) => void send(result)} />
        </>
      )}
      {step === 'sending' && <Spinner label="Saving your new face scan…" />}
      {step === 'done' && <Notice tone="green">Your face scan was updated.</Notice>}
    </Card>
  );
}

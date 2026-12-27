import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';
type Fingerprint = () => string;

export function useAutosave(
  save: () => Promise<string | void>,
  dependencies: readonly unknown[],
  delay = 800,
  enabled = true,
  fingerprint: Fingerprint = () => JSON.stringify(dependencies),
  resetKey?: unknown,
) {
  const [state, setState] = useState<SaveState>('idle');
  const [error, setError] = useState<string>();
  const saving = useRef<{ queued: boolean; force: boolean } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const saveRef = useRef(save);
  const enabledRef = useRef(enabled);
  // Avoid serializing the entire manuscript on preview, focus or status updates.
  const currentFingerprint = useMemo(fingerprint, [...dependencies, resetKey]);
  const baseline = useRef(currentFingerprint);
  const dependenciesFingerprintRef = useRef(currentFingerprint);
  const resetKeyRef = useRef(resetKey);
  saveRef.current = save;
  enabledRef.current = enabled;
  dependenciesFingerprintRef.current = currentFingerprint;

  const clearTimer = useCallback(() => {
    if (timer.current !== undefined) {
      window.clearTimeout(timer.current);
      timer.current = undefined;
    }
  }, []);

  const saveNow = useCallback(async (force = true) => {
    if (!enabledRef.current) return;
    clearTimer();
    if (saving.current) {
      saving.current.queued = true;
      saving.current.force ||= force;
      return;
    }
    const request = { queued: false, force: false };
    saving.current = request;
    setState('saving');
    setError(undefined);
    const submittedFingerprint = dependenciesFingerprintRef.current;
    try {
      const savedFingerprint = await saveRef.current();
      if (saving.current !== request) return;
      baseline.current = savedFingerprint ?? submittedFingerprint;
      setState('saved');
    } catch (reason) {
      if (saving.current !== request) return;
      setState('error');
      setError(reason instanceof Error ? reason.message : '保存失败');
      throw reason;
    } finally {
      if (saving.current === request) {
        saving.current = null;
        if (request.force && enabledRef.current) {
          void saveNow(true).catch(() => undefined);
        } else if (request.queued && dependenciesFingerprintRef.current !== baseline.current) {
          setState('dirty');
          if (enabledRef.current) timer.current = window.setTimeout(() => void saveNow(false).catch(() => undefined), delay);
        }
      }
    }
  }, [clearTimer, delay]);

  useEffect(() => {
    if (resetKeyRef.current !== resetKey) {
      saving.current = null;
      resetKeyRef.current = resetKey;
      baseline.current = currentFingerprint;
      clearTimer();
      setState('idle');
      setError(undefined);
      return;
    }
    // Until the response arrives, even an undo to the old baseline may need a new save.
    if (saving.current) {
      saving.current.queued = true;
      return;
    }
    if (currentFingerprint === baseline.current) {
      setState((previous) => previous === 'dirty' ? 'idle' : previous);
      return;
    }
    setState('dirty');
    clearTimer();
    if (enabled) timer.current = window.setTimeout(() => void saveNow(false).catch(() => undefined), delay);
    return clearTimer;
  }, [currentFingerprint, delay, enabled, resetKey, clearTimer, saveNow]);

  useEffect(() => () => {
    saving.current = null;
    clearTimer();
  }, [clearTimer]);

  return { state, error, saveNow };
}

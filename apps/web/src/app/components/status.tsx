import { CLI_PACKAGE } from '@agents-coworkers/protocol';
import { ApiError } from '../../api';
import { CopyText, Problems } from '../../ui';
import { Beside } from './stand';

export function Loading() {
  return <p class="muted">Loading…</p>;
}

export function Failure({ error }: { error: unknown }) {
  if (!error) return null;
  const known = error instanceof ApiError;
  return (
    <div class="failure" role="alert">
      <p>{known ? error.message : 'Something went wrong. Try again.'}</p>
      {known ? <Problems items={error.problems} /> : null}
    </div>
  );
}

export const isGone = (error: unknown) => error instanceof ApiError && (error.status === 404 || error.status === 410);

export function SignedOut() {
  return (
    <Beside pose="search">
      <h1>You are not signed in</h1>
      <p>Sign in from your terminal; it opens this page signed in.</p>
      <CopyText text={`npx ${CLI_PACKAGE} open`} />
    </Beside>
  );
}

export function NotAllowed({ what }: { what: string }) {
  return (
    <Beside pose="facepalm">
      <h1>Not for you</h1>
      <p>{what}</p>
      <p>
        <a href="/">Go home</a>
      </p>
    </Beside>
  );
}

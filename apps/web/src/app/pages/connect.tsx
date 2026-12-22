import { connectPath, isCode } from '@agents-coworkers/core/links';
import { useRoute } from 'preact-iso';
import { CommandBox, connectLine } from '../components/command';
import { Beside } from '../components/stand';
import { Loading } from '../components/status';
import { useServer } from '../queries';

// The code in this address is used up by the terminal, so the page never calls the setup endpoint.
export default function Connect() {
  const server = useServer();
  const code = useRoute().params.code ?? '';
  if (!isCode(code))
    return (
      <Beside pose="facepalm">
        <h1>This link is not complete</h1>
        <p>Copy the whole connect link and open it again, or ask for a new one in your settings.</p>
      </Beside>
    );
  if (!server.data) return <Loading />;
  return (
    <Beside pose="type">
      <h1>Connect this computer</h1>
      <p>Run this in a terminal on the computer where your coding agents work:</p>
      <CommandBox command={connectLine(server.data.connectCommand, `${location.origin}${connectPath(code)}`)}>
        <p>
          It sets up the reporter for Claude Code, Codex and OpenCode, so your sessions show up in the office. Only
          coarse status is sent, like "editing", "running a command" or "waiting for you"; never your code, prompts,
          files or project names.
        </p>
        <p>The link works once and runs out after half an hour. If it has, ask for a new one in your settings.</p>
      </CommandBox>
    </Beside>
  );
}

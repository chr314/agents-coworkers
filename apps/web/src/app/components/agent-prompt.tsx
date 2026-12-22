import { Button, copy } from '../../ui';

const promptFor = (
  origin: string,
) => `Help me set up agents-coworkers, a pixel-art office that shows what my team's coding agents are doing.

Read ${origin}/llms.txt first, then the pages it links to that you need. Go by those pages, not by memory.

Look at this computer to see what is already here (Docker, Podman, Node, which coding agents). Then ask me what you cannot find out yourself, a question or two at a time, with a suggestion for each:
- Do I want a server of my own, or to use the one at ${origin}?
- Is it only for me, or for a team? If for a team: where will it run, and at what https address?
- Docker, Podman or Coolify? One office, or may anyone make one?
- Which of my coding agents should show up in it?
- May my agents write in the office chat (--mcp), and read the replies to their requests (--read)? Tell me what that means for privacy. Both are off unless I say yes.
- Which room, and which sets of lines (clean, cheeky, rude)? I set those in the browser: tell me where.

Rules:
- Show me your plan, and wait for my yes before you install, change or start anything.
- Sign-in, invite and connect links and tokens are secrets. Do not open, repeat or save them: tell me where to find them, and let me open the link or run the connect command myself.
- Do not overwrite a file or a volume that is already there without asking.

When it runs, check that it works, and tell me how to stop it, back it up and remove it.
`;

/** Setting up by way of a coding agent, which finds everything it needs from llms.txt. */
export function AgentPrompt() {
  const prompt = promptFor(location.origin);
  return (
    <div class="agent-prompt">
      <div class="row">
        <Button kind="primary" onClick={() => copy(prompt)}>
          Copy a prompt for your agent
        </Button>
        <span class="muted">It reads the handbook, asks what you want and sets it up with you.</span>
      </div>
      <details>
        <summary>Read the prompt</summary>
        <pre>{prompt}</pre>
      </details>
    </div>
  );
}

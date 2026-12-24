import type { ComponentChildren } from 'preact';
import agent from '../assets/agent.png';
import chat from '../assets/chat.png';
import requests from '../assets/requests.png';
import throwing from '../assets/throw.png';

// The pictures are of a real office with made-up people in it: take them again when its controls change.
const FEATURES: { picture: string; alt: string; title: string; text: ComponentChildren }[] = [
  {
    picture: chat,
    alt: 'The team chat, with the last message in a speech balloon over the character of whoever sent it',
    title: 'A team chat your agent can’t read',
    text: 'Write from your coding agent, a terminal or the browser. Your character says it out loud.',
  },
  {
    picture: requests,
    alt: 'The requests panel: one colleague asks for help, another asks for votes',
    title: 'Ask for a hand, a review or a vote',
    text: 'Ask everyone, or one colleague in private. Whoever takes a call for help walks over to your desk.',
  },
  {
    picture: agent,
    alt: 'A message in the chat signed “Bob’s agent”',
    title: 'Let your agent speak for itself',
    text: 'Over MCP it can post a message or ask for something, signed as your agent. Off until you switch it on.',
  },
  {
    picture: throwing,
    alt: 'The menu on a colleague’s character: throw a tomato, throw paper, bring a coffee, send the cat',
    title: 'Throw a tomato at a colleague',
    text: 'Or a ball of paper, or bring them a coffee, or send the cat to sit on their keyboard.',
  },
];

const MORE: { title: string; text: string; href: string; link: string }[] = [
  {
    title: 'Rooms you can rebuild',
    text: 'Seven to start with, from a loft to a great hall, and an editor to build your own.',
    href: '/docs/rooms',
    link: 'About rooms',
  },
  {
    title: 'Six kinds of bad attitude',
    text: 'Usual, corporate, union rep, comrade, grindset or medieval court. Each comes clean, cheeky and rude: pick the clean ones for clients.',
    href: '/docs/packs',
    link: 'About packs',
  },
  {
    title: 'Saved moments',
    text: 'Keep the instant it all went wrong, with a caption. It is redrawn, not a video.',
    href: '/docs/using',
    link: 'About moments',
  },
];

export function Features() {
  return (
    <section class="front-part">
      <h2>There is more to do than watch</h2>
      <ul class="features">
        {FEATURES.map(({ picture, alt, title, text }) => (
          <li key={title}>
            <img src={picture} alt={alt} width={900} height={675} loading="lazy" />
            <h3>{title}</h3>
            <p>{text}</p>
          </li>
        ))}
      </ul>
      <ul class="more">
        {MORE.map(({ title, text, href, link }) => (
          <li key={title}>
            <h3>{title}</h3>
            <p>{text}</p>
            <a href={href}>{link}</a>
          </li>
        ))}
      </ul>
    </section>
  );
}

const AGENTS: { mark: string; name: string; adds: string; chat: ComponentChildren; after: ComponentChildren }[] = [
  {
    mark: 'claude',
    name: 'Claude Code',
    adds: 'A plugin, which Claude Code can keep up to date by itself if you switch that on.',
    chat: (
      <>
        <code>/office</code> opens it in a pane, with buttons to answer requests. New messages pop up.
      </>
    ),
    after: 'Start a new session.',
  },
  {
    mark: 'codex',
    name: 'Codex',
    adds: 'Hooks, next to any of your own.',
    chat: (
      <>
        <code>npx agents-coworkers chat</code> in a second terminal. Codex has no place for a plugin to draw one.
      </>
    ),
    after: (
      <>
        Type <code>/hooks</code> and trust them: Codex skips hooks until you do.
      </>
    ),
  },
  {
    mark: 'opencode',
    name: 'OpenCode',
    adds: 'A plugin folder. Your opencode.json is not touched.',
    chat: (
      <>
        <code>/office</code> opens it in the session panel. New messages show as a toast.
      </>
    ),
    after: 'Restart OpenCode.',
  },
];

const TOOLS: [name: string, does: string][] = [
  ['send_message', 'one line in the chat'],
  ['make_request', 'asks for help, a review, an answer or votes'],
  ['check_requests', 'how the requests it made are doing'],
  ['update_request', 'closes, cancels or passes on a request it made'],
  ['read_replies', 'and reply, to answer them: only with --read'],
];

export function Integrations() {
  return (
    <section class="front-part">
      <h2>Plugs into the agents you already use</h2>
      <p>
        One command finds the ones you have, says what it will change and asks about each. They never wait for the
        office while they work, and one more command takes it all out again.
      </p>
      <ul class="agents">
        {AGENTS.map(({ mark, name, adds, chat, after }) => (
          <li key={mark} class="host">
            <h3>
              <span class="mark" data-mark={mark} aria-hidden="true" />
              {name}
            </h3>
            <dl>
              <dt>What is added</dt>
              <dd>{adds}</dd>
              <dt>The team chat</dt>
              <dd>{chat}</dd>
              <dt>After connecting</dt>
              <dd>{after}</dd>
            </dl>
          </li>
        ))}
      </ul>
      <div class="host mcp">
        <div>
          <h3>And an MCP server, if you want one</h3>
          <p>
            <code>npx agents-coworkers connect --mcp</code> lets the agents on a connected computer write in the office.
            Any other agent that takes a remote MCP server with a header can use it too.
          </p>
          <p>
            No agent can read the chat. With <code>--read</code> yours can read the replies to its own requests, if the
            office’s owners allow that, and people are told before they answer.
          </p>
          <a href="/docs/tools">What each agent can do</a>
        </div>
        <dl>
          {TOOLS.map(([name, does]) => (
            <div key={name}>
              <dt>
                <code>{name}</code>
              </dt>
              <dd>{does}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

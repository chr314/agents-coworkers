/**
 * A message leaves this machine only because a person typed it. Nothing here
 * reads the conversation or hands anything to the model: the commands run
 * this code, and what they show is drawn for the person alone.
 */

// Types only, erased when OpenCode loads the file.
import type { Plugin } from '@opencode/plugin/tui';
import {
  type ChatMe,
  type ChatMessage,
  type ChatStatus,
  createChat,
  fetchRequest,
  type OfficeRequest,
  timerAfter,
} from './core/chat.js';
import { COMMAND, clock, footer, lifetime, news, parseOffice, said, short, TEXT } from './core/office.js';
import { requestDialogs } from './core/request-dialogs.js';
import { openRequests, requestStatus, requestTitle } from './core/requests.js';
import { loadSettings } from './core/settings.js';

const PANEL = 'agents-coworkers.office';
const SETUP_HINT = 'Not set up: run npx agents-coworkers connect, then restart OpenCode.';

type View = {
  status: ChatStatus;
  me: ChatMe | null;
  messages: ChatMessage[];
  requests: OfficeRequest[];
  unread: number;
  note: string | null;
  link: string | null;
};

export default {
  id: 'agents-coworkers.tui',
  setup(context) {
    const { url, token } = loadSettings();
    const [view, setView] = context.storage.memory<View>('office', {
      initial: { status: 'off', me: null, messages: [], requests: [], unread: 0, note: null, link: null },
    });
    const isPanelShown = () => context.ui.panel.current()?.name === PANEL;

    const chat = createChat({
      url,
      token,
      request: fetchRequest,
      after: timerAfter,
      setupHint: 'run npx agents-coworkers connect first',
      onChange: ({ fresh }) => {
        const announce = fresh.length > 0 && !isPanelShown();
        setView((draft) => {
          draft.status = chat.state.status;
          draft.me = chat.state.me;
          draft.messages = [...chat.state.messages];
          draft.requests = openRequests(chat.state.requests, chat.state.me);
          if (announce) draft.unread += fresh.length;
        });
        const pop = news(fresh, chat.state.me);
        if (pop && (pop.poke || announce)) context.ui.toast.show({ title: TEXT.title, message: short(pop.text, 160) });
      },
    });
    setView((draft) => {
      draft.status = url && token ? 'connecting' : 'off';
    });
    chat.start();

    const say = async (typed: string) => {
      const result = await chat.send(typed);
      setView((draft) => {
        draft.note = result.ok ? null : result.problem;
      });
      if (result.ok) context.ui.toast.show({ message: TEXT.sent, variant: 'success' });
      else if (result.problem) context.ui.toast.show({ message: result.problem, variant: 'error' });
    };

    const write = async () => {
      const typed = await context.ui.dialog.prompt({ title: TEXT.title, placeholder: TEXT.placeholder });
      if (typed) await say(typed);
    };

    const answerRequests = async () => {
      if (chat.state.status !== 'online') {
        context.ui.toast.show({ message: footer(chat.state.status, null, null, SETUP_HINT), variant: 'error' });
        return;
      }
      const done = await requestDialogs(chat, {
        select: (title, options) => context.ui.dialog.select({ title, options }),
        prompt: (title, placeholder) => context.ui.dialog.prompt({ title, placeholder }),
      });
      if (done === null) return;
      if (done.ok) context.ui.toast.show({ message: 'Done.', variant: 'success' });
      else context.ui.toast.show({ message: done.problem, variant: 'error' });
    };

    const personalLink = async () => {
      const made = await chat.personalLink();
      if ('problem' in made) {
        context.ui.toast.show({ message: made.problem, variant: 'error' });
        return;
      }
      setView((draft) => {
        draft.link = made.url;
      });
      timerAfter(made.seconds * 1000, () =>
        setView((draft) => {
          if (draft.link === made.url) draft.link = null;
        }),
      );
      // The link signs a browser in as this person: shown to them, never to the model.
      await context.ui.dialog.alert({
        title: TEXT.linkLabel,
        message: `${made.url}\n\nOpen it in a browser within ${lifetime(made.seconds)}. It works once.`,
      });
    };

    const show = () => {
      if (!context.ui.panel.open(PANEL)) {
        context.ui.toast.show({ message: `Open a session first, or send with /${COMMAND} <message>.` });
        return;
      }
      setView((draft) => {
        draft.unread = 0;
      });
    };

    context.keymap.layer(() => ({
      mode: 'global',
      commands: [
        {
          id: 'agents-coworkers.office',
          title: 'Office chat',
          description: TEXT.description,
          group: 'Office',
          palette: true,
          slash: { name: COMMAND, arguments: true },
          run: async (input) => {
            const asked = parseOffice(input ?? '');
            if (asked.kind === 'open') return personalLink();
            if (asked.kind === 'say') return say(asked.text);
            show();
          },
        },
        {
          id: 'agents-coworkers.requests',
          title: 'Office requests',
          description: 'Ask colleagues for help, a review, an answer or a vote, and answer theirs',
          group: 'Office',
          palette: true,
          run: () => void answerRequests(),
        },
      ],
    }));

    context.ui.slot({
      append: 'prompt.footer.status',
      render: () =>
        view.unread > 0 ? <text fg={context.theme.text.feedback.info.base}>{TEXT.unread(view.unread)}</text> : null,
    });

    context.ui.slot({
      append: 'session.panel',
      render: (panel) => <>{panel.name === PANEL ? <OfficePanel /> : null}</>,
    });

    function OfficePanel() {
      const muted = context.theme.text.muted;
      setView((draft) => {
        draft.unread = 0;
      });
      // While the panel has the keyboard, Enter writes a message and R opens the requests.
      context.keymap.layer(() => ({
        commands: [
          { id: 'agents-coworkers.office.write', title: 'Write to the office', bind: 'enter', run: () => void write() },
          { id: 'agents-coworkers.office.requests', title: 'Requests', bind: 'r', run: () => void answerRequests() },
        ],
      }));
      return (
        <box flexDirection="column" width="100%" height="100%" paddingLeft={1} paddingRight={1}>
          <text fg={context.theme.text.base}>{TEXT.title}</text>
          <scrollbox flexGrow={1} stickyScroll stickyStart="bottom">
            {view.messages.length === 0 ? <text fg={muted}>{TEXT.empty}</text> : null}
            {view.messages.map((m) => (
              <box flexDirection="row">
                <text fg={muted}>{`${clock(m.at)} `}</text>
                <text fg={m.color}>{m.name}</text>
                <text fg={m.action === undefined ? context.theme.text.base : muted} wrapMode="word" flexShrink={1}>
                  {m.action === undefined ? `: ${said(m)}` : ` ${m.text}`}
                </text>
              </box>
            ))}
          </scrollbox>
          {view.requests.length > 0 ? <text fg={context.theme.text.base}>{TEXT.requestsTitle}</text> : null}
          {view.requests.map((r) => (
            <text fg={muted} wrapMode="word">
              {requestTitle(r, view.me) +
                (requestStatus(r, view.me) ? ` (${requestStatus(r, view.me)})` : '') +
                `: ${short(r.text, 90)}`}
            </text>
          ))}
          {view.note ? <text fg={context.theme.text.feedback.error.base}>{view.note}</text> : null}
          {view.link ? <text fg={context.theme.text.base}>{`${view.link} ${TEXT.linkNote}`}</text> : null}
          <text fg={muted}>{footer(view.status, view.me, 'OpenCode', SETUP_HINT)}</text>
          {view.status === 'online' ? (
            <text
              fg={muted}
            >{`Enter: write a message. R: ask for something, or answer a request. ${TEXT.actions} ${TEXT.openHint}`}</text>
          ) : null}
        </box>
      );
    }

    return () => chat.stop();
  },
} satisfies Plugin.Definition;

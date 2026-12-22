export const COMMAND = 'office';
export const OPEN_WORD = 'open';
export function parseOffice(args) {
    const line = String(args ?? '').trim();
    if (line === '')
        return { kind: 'show' };
    if (line.toLowerCase() === OPEN_WORD)
        return { kind: 'open' };
    return { kind: 'say', text: line };
}
export const TEXT = {
    title: 'Office chat',
    description: 'Open the office chat, send a message to it (/office <message>), or get a link to the office in a browser (/office open)',
    argumentHint: '[message | open]',
    empty: 'Nobody has said anything yet.',
    placeholder: 'Say something to the office',
    closed: 'Chat is switched off in this office.',
    denied: 'The server refused your token. Ask for a new one.',
    offline: 'The office server is not answering. Trying again…',
    connecting: 'Connecting…',
    actions: 'Or do something to a colleague: !tomato, !paper, !coffee or !cat, then a name.',
    requests: 'Need something? !help, !review or !ask [@name] <what>, or !poll <question> | <a> | <b>.',
    numbered: 'Answer one by its number: 1 done. /requests lists them.',
    requestsTitle: 'Requests',
    ask: 'Ask for something',
    openHint: `/${COMMAND} ${OPEN_WORD} gives a link to watch the office in a browser, signed in as you.`,
    sent: 'Sent to the office.',
    nothingToSend: 'Nothing to send.',
    linkNote: '(works once, for a short while)',
    linkLabel: 'Open the office as you',
    online: (name, agent) => `You are ${name ?? 'connected'}.${agent ? ` ${agent} does not see this chat.` : ''}`,
    unread: (n) => `Office chat: ${n} new (/${COMMAND})`,
};
/** What a line says, without the commands a notice ends with: every chat has its own way to answer. */
export function said(m) {
    const hint = m.request?.hint;
    return hint && m.text.endsWith(hint) ? m.text.slice(0, -hint.length).trimEnd() : m.text;
}
export function sentence(m) {
    return `${m.name}${m.action === undefined ? ':' : ''} ${said(m)}`;
}
export function clock(at) {
    const d = new Date(at);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
export function short(line, max) {
    const chars = [...line];
    return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : line;
}
export function lifetime(seconds) {
    return seconds >= 120 ? `${Math.round(seconds / 60)} minutes` : `${seconds} seconds`;
}
export function footer(status, me, agent, setupHint) {
    switch (status) {
        case 'off':
            return setupHint;
        case 'denied':
            return TEXT.denied;
        case 'closed':
            return TEXT.closed;
        case 'offline':
            return TEXT.offline;
        case 'connecting':
            return TEXT.connecting;
        default:
            return TEXT.online(me?.name, agent);
    }
}
/**
 * Most likely first. For UIs that cannot ask Node (the Claude Code mod), so
 * they find the same file as the reporter.
 */
export function configFileCandidates({ configDir, xdgConfigHome, appData, home, }) {
    const dirs = configDir
        ? [configDir]
        : [
            xdgConfigHome && `${xdgConfigHome}/agents-coworkers`,
            appData && `${appData}/agents-coworkers`,
            home && `${home}/.config/agents-coworkers`,
        ].filter((dir) => Boolean(dir));
    return [...new Set(dirs)].map((dir) => `${dir}/config.json`);
}
export function settingsFromFile(text) {
    try {
        const value = JSON.parse(text);
        const url = typeof value?.url === 'string' ? value.url.trim().replace(/\/+$/, '') : '';
        const token = typeof value?.token === 'string' ? value.token.trim() : '';
        return url && token ? { url, token } : null;
    }
    catch {
        return null;
    }
}

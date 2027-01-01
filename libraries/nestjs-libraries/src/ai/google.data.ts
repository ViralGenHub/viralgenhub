// Data read from Google and YouTube may go only to the channel's owner or to
// "agents expressly approved by that user" (YouTube developer policies III.E.3).
// Nobody can give that approval in the app yet, so none of it reaches our AI
// provider. When a workspace can, this is the one place that decides.
const GOOGLE_PROVIDERS = ['youtube', 'gmb'];

export const isGoogleData = (provider?: string | null): boolean =>
  GOOGLE_PROVIDERS.includes((provider || '').toLowerCase());

const LABEL: Record<string, string> = {
  youtube: 'YouTube channel',
  gmb: 'Google Business location',
};

const label = (provider: string) => LABEL[provider.toLowerCase()];

// The channel as named in a message an assistant may read.
export const channelLabel = (provider: string, name: string): string =>
  isGoogleData(provider) ? label(provider) : name;

type Channel = {
  id: string;
  name: string;
  platform: string;
  nameIsCustom?: boolean;
  [key: string]: unknown;
};

// In the app's own chat the assistant knows such a channel only by this code.
// The browser shows the real name in its place, so the user never sees the code
// and the AI provider never sees the name.
const channelCode = (id: string) => `[channel:${id}]`;
const CODE = /\[channel:([\w-]+)\]/g;
// the end of an answer that is still being written
const UNFINISHED_CODE = /\[channel:[\w-]*$/;

export const hasChannelCode = (value: unknown): boolean =>
  (JSON.stringify(value) || '').includes('[channel:');

export const showChannelNames = (
  text: string,
  channels: { id: string; name: string }[],
  escape: (name: string) => string = (name) => name
): string =>
  text
    .replace(CODE, (_code, id) => {
      const name = channels.find((c) => c.id === id)?.name;
      return name ? escape(name) : 'your channel';
    })
    .replace(UNFINISHED_CODE, '');

// Tells the assistant which of its codes the user means when they type a name.
export const channelMentions = (
  text: string,
  channels: { id: string; name: string; identifier: string }[]
): string[] =>
  channels
    .filter(
      (c) =>
        isGoogleData(c.identifier) &&
        !!c.name?.trim() &&
        text.toLowerCase().includes(c.name.trim().toLowerCase())
    )
    .map((c) => channelCode(c.id));

// The channel's name, handle and picture come from Google. A name the customer
// typed in ViralGenHub does not. Outside our chat nothing can turn a code back
// into a name, so there unnamed channels are numbered instead.
export const channelsForAi = <T extends Channel>(channels: T[], codes = false): T[] => {
  const seen: Record<string, number> = {};
  return channels.map((channel) => {
    if (!isGoogleData(channel.platform)) {
      return channel;
    }
    const n = (seen[channel.platform] = (seen[channel.platform] || 0) + 1);
    const hidden = codes ? channelCode(channel.id) : `${label(channel.platform)} ${n}`;
    return {
      ...channel,
      name: channel.nameIsCustom ? channel.name : hidden,
      picture: '/no-picture.jpg',
      display: undefined,
    };
  });
};

// What our own assistant may read from a tool. Assistants the customer connects
// themselves (MCP, API) are not passed through here.
export const toolOutputForAi = (tool: string, result: any, codes = false): any => {
  const output = result?.output;
  if (tool === 'integrationList' && Array.isArray(output)) {
    return { ...result, output: channelsForAi(output, codes) };
  }
  if (tool === 'postsListTool' && Array.isArray(output?.posts)) {
    return {
      ...result,
      output: {
        ...output,
        posts: output.posts.map((post: any) =>
          isGoogleData(post.platform)
            ? {
                ...post,
                integrationName:
                  codes && post.integrationId
                    ? channelCode(post.integrationId)
                    : label(post.platform),
              }
            : post
        ),
      },
    };
  }
  if (tool === 'ideasList' && Array.isArray(output?.ideas)) {
    return {
      ...result,
      output: {
        ...output,
        // 'workspace' = copied from another workspace, which hides the real source
        ideas: output.ideas.filter(
          (idea: any) =>
            !isGoogleData(idea.sourcePlatform) && idea.sourcePlatform !== 'workspace'
        ),
      },
    };
  }
  return result;
};

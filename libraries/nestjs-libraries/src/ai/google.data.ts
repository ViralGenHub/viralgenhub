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

// The channel's name, handle and picture come from Google. A name the customer
// typed in ViralGenHub does not. Several unnamed channels are numbered, so the
// assistant can still tell them apart.
export const channelsForAi = <T extends Channel>(channels: T[]): T[] => {
  const seen: Record<string, number> = {};
  return channels.map((channel) => {
    if (!isGoogleData(channel.platform)) {
      return channel;
    }
    const n = (seen[channel.platform] = (seen[channel.platform] || 0) + 1);
    return {
      ...channel,
      name: channel.nameIsCustom ? channel.name : `${label(channel.platform)} ${n}`,
      picture: '/no-picture.jpg',
      display: undefined,
    };
  });
};

// What our own assistant may read from a tool. Assistants the customer connects
// themselves (MCP, API) are not passed through here.
export const toolOutputForAi = (tool: string, result: any): any => {
  const output = result?.output;
  if (tool === 'integrationList' && Array.isArray(output)) {
    return { ...result, output: channelsForAi(output) };
  }
  if (tool === 'postsListTool' && Array.isArray(output?.posts)) {
    return {
      ...result,
      output: {
        ...output,
        posts: output.posts.map((post: any) =>
          isGoogleData(post.platform)
            ? { ...post, integrationName: label(post.platform) }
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

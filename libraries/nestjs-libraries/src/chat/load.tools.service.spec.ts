jest.mock('@mastra/core/agent', () => ({ Agent: class {} }));
jest.mock('@mastra/memory', () => ({ Memory: class {} }));
jest.mock('@gitroom/nestjs-libraries/chat/mastra.store', () => ({ pStore: {} }));
jest.mock('@gitroom/nestjs-libraries/ai/ai.config', () => ({ aiSdkTextModel: () => ({}) }));
jest.mock('@gitroom/nestjs-libraries/chat/tools/tool.list', () => ({ toolList: ['channels', 'schedule'] }));

import { LoadToolsService } from './load.tools.service';

describe('tools for our own assistant', () => {
  const schedule = jest.fn(async () => ({ output: [] as any[] }));
  const service = new LoadToolsService({
    get: (tool: string) => tool === 'schedule' ? ({
      name: 'integrationSchedulePostTool',
      run: () => ({ execute: schedule }),
    }) : ({
      name: 'integrationList',
      run: () => ({
        execute: async () => ({ output: [{ id: 'a', name: 'Secret', platform: 'youtube' }] }),
      }),
    }),
  } as any);

  it('uses codes in our chat, and never lets one into a post', async () => {
    const own = await service.loadAgentTools();
    const chat = { requestContext: new Map([['ui', 'true']]) };
    expect((await own.integrationList.execute({}, chat)).output[0].name).toBe('[channel:a]');
    const refused = await own.integrationSchedulePostTool.execute({ text: 'See [channel:a]' }, chat);
    expect(refused.output.errors).toMatch(/without it/);
    expect(schedule).not.toHaveBeenCalled();
    await own.integrationSchedulePostTool.execute({ text: 'Hello' }, chat);
    expect(schedule).toHaveBeenCalledTimes(1);
  });

  it('cleans what our assistant reads, and not what a connected assistant reads', async () => {
    const own = await service.loadAgentTools();
    const connected = await service.loadTools();
    expect((await own.integrationList.execute({}, {})).output[0].name).toBe('YouTube channel 1');
    expect((await connected.integrationList.execute({}, {})).output[0].name).toBe('Secret');
  });
});

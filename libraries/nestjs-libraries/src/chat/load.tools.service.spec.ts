jest.mock('@mastra/core/agent', () => ({ Agent: class {} }));
jest.mock('@mastra/memory', () => ({ Memory: class {} }));
jest.mock('@gitroom/nestjs-libraries/chat/mastra.store', () => ({ pStore: {} }));
jest.mock('@gitroom/nestjs-libraries/ai/ai.config', () => ({ aiSdkTextModel: () => ({}) }));
jest.mock('@gitroom/nestjs-libraries/chat/tools/tool.list', () => ({ toolList: ['channels'] }));

import { LoadToolsService } from './load.tools.service';

describe('tools for our own assistant', () => {
  const service = new LoadToolsService({
    get: () => ({
      name: 'integrationList',
      run: () => ({
        execute: async () => ({ output: [{ id: 'a', name: 'Secret', platform: 'youtube' }] }),
      }),
    }),
  } as any);

  it('cleans what our assistant reads, and not what a connected assistant reads', async () => {
    const own = await service.loadAgentTools();
    const connected = await service.loadTools();
    expect((await own.integrationList.execute({}, {})).output[0].name).toBe('YouTube channel 1');
    expect((await connected.integrationList.execute({}, {})).output[0].name).toBe('Secret');
  });
});

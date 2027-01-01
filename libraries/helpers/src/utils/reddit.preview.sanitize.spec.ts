import { readFileSync } from 'fs';
import { join } from 'path';

// the preview component can't be rendered here, so its source is checked
describe('Reddit preview', () => {
  it('sanitises every piece of HTML it inserts', () => {
    const source = readFileSync(
      join(
        __dirname,
        '../../../../apps/frontend/src/components/new-launch/providers/reddit/reddit.provider.tsx'
      ),
      'utf8'
    );
    const inserted = source.match(/__html:\s*[^\n]+/g) || [];
    expect(inserted).toHaveLength(2);
    inserted.forEach((line) =>
      expect(line).toMatch(/__html:\s*sanitizePostContent\(/)
    );
  });
});

// The real sanitiser on a jsdom window (the config stubs isomorphic-dompurify).
// The jest-environment-jsdom copy of jsdom is commonjs; canvas is optional and
// not built everywhere
jest.mock('canvas', () => ({}), { virtual: true });
jest.mock('isomorphic-dompurify', () => {
  const path = require('path');
  const { JSDOM: Dom } = require(
    require.resolve('jsdom', {
      paths: [path.dirname(require.resolve('jest-environment-jsdom'))],
    })
  );
  const purify = require('dompurify')(new Dom('').window);
  return { __esModule: true, default: purify };
});

const { sanitizePostContent } = require('./sanitize.post.content');

const makeDocument = () => {
  const path = require('path');
  const { JSDOM } = require(
    require.resolve('jsdom', {
      paths: [path.dirname(require.resolve('jest-environment-jsdom'))],
    })
  );
  return new JSDOM('').window.document;
};

describe('sanitizePostContent', () => {
  it('drops data-* attributes the app does not write', () => {
    const html = sanitizePostContent(
      '<p><span data-tooltip-id="tooltip" data-tooltip-html="x" data-anything="y">hi</span></p>'
    );
    expect(html).toBe('<p><span>hi</span></p>');
  });

  it.each(['12345', 'urn:li:organization:123', '<@U1>'])(
    'keeps a mention with id %s',
    (id) => {
      const document = makeDocument();
      const el = document.createElement('span');
      el.className = 'mention';
      el.setAttribute('data-mention-id', id);
      el.setAttribute('data-mention-label', 'Acme: Ltd');
      el.textContent = '@Acme';
      const out = document.createElement('div');
      out.innerHTML = sanitizePostContent(`<p>${el.outerHTML}</p>`);
      const span = out.querySelector('span')!;
      expect(span.getAttribute('data-mention-id')).toBe(id);
      expect(span.getAttribute('data-mention-label')).toBe('Acme: Ltd');
    }
  );
});

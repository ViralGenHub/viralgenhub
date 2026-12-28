// Estimated prices in USD per million tokens. A model that is not listed has
// no known dollar figure and counts against the cap at the highest price here.

export interface Price {
  input: number;
  output: number;
  cacheRead: number;
  // the listed price holds only up to this prompt size
  maxPrompt?: number;
}

export interface Tokens {
  input: number; // the whole prompt, cached part included
  output: number;
  cached: number;
}

export const PRICES: Record<string, Price> = {
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, maxPrompt: 100000 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
  'claude-sonnet-5-6': { input: 2, output: 10, cacheRead: 0.1 },
  'claude-opus-5-6': { input: 4, output: 20, cacheRead: 0.2 },
  'claude-fable-5-2': { input: 8, output: 40, cacheRead: 0.2 },
};

export const HIGHEST: Price = Object.values(PRICES).reduce((a, b) =>
  b.output > a.output ? b : a
);

// OpenRouter writes anthropic/claude-sonnet-5.5
const normal = (model: string) =>
  model.replace(/^anthropic\//, '').replace(/(\d)\.(\d)/g, '$1-$2');

export const priceOf = (model: string, promptTokens: number): Price | null => {
  const id = normal(model);
  const price = Object.prototype.hasOwnProperty.call(PRICES, id)
    ? PRICES[id]
    : null;
  return price && (!price.maxPrompt || promptTokens <= price.maxPrompt)
    ? price
    : null;
};

// millionths of a dollar: tokens times dollars per million
export const microsFor = (price: Price, tokens: Tokens): number => {
  const cached = Math.min(tokens.cached, tokens.input);
  return Math.ceil(
    (tokens.input - cached) * price.input +
      cached * price.cacheRead +
      tokens.output * price.output
  );
};

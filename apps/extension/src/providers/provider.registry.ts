import { CookieProvider } from './cookie-provider.interface';
import { skoolProvider } from './list/skool.provider';

// Injected by vite.config.ts (EXT_SKOOL=off removes the Skool provider). Undefined
// outside that build (dev config), where Skool stays on.
declare const __SKOOL__: boolean | undefined;
const skoolOn = typeof __SKOOL__ === 'undefined' || __SKOOL__;

export const providers: CookieProvider[] = skoolOn ? [skoolProvider] : [];

const providerMap = new Map<string, CookieProvider>(
  providers.map((p) => [p.identifier, p])
);

export function getAllProviders(): CookieProvider[] {
  return providers;
}

export function getProvider(identifier: string): CookieProvider | undefined {
  return providerMap.get(identifier);
}

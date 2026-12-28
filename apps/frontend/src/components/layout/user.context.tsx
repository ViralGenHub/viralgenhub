'use client';

import { createContext, FC, ReactNode, useContext } from 'react';
import { User } from '@prisma/client';
import {
  pricing,
  PricingInnerInterface,
} from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
export const UserContext = createContext<
  | undefined
  | (User & {
      orgId: string;
      tier: PricingInnerInterface;
      publicApi: string;
      role: 'USER' | 'ADMIN' | 'SUPERADMIN';
      totalChannels: number;
      isLifetime?: boolean;
      impersonate: boolean;
      allowTrial: boolean;
      isTrailing: boolean;
      streakSince: string | null;
      // security phase B5a: 2FA requirement for this person (see /user/self)
      security?: {
        // has any second step (authenticator app or passkey)
        enabled: boolean;
        // show the soft "add two-step sign-in" banner
        nudge: boolean;
        reason: 'org' | 'staff' | null;
        satisfied: boolean;
        blocked: boolean;
        forceSetup: boolean;
        graceDaysLeft: number | null;
        graceEndsAt: string | null;
      };
      engineUi?: {
        comments?: boolean;
        suggestions?: boolean;
        commentSpend?: boolean;
        commentAuto?: boolean;
        audienceFit?: boolean;
        pageTidy?: boolean;
        overview: boolean;
        ideas: boolean;
        results: boolean;
        brand: boolean;
        locked?: { ideas: boolean; results: boolean; brand: boolean };
      };
    })
>(undefined);
export const ContextWrapper: FC<{
  user: User & {
    orgId: string;
    tier: 'FREE' | 'STANDARD' | 'PRO' | 'ULTIMATE' | 'TEAM';
    role: 'USER' | 'ADMIN' | 'SUPERADMIN';
    publicApi: string;
    totalChannels: number;
  };
  children: ReactNode;
}> = ({ user, children }) => {
  const values = user
    ? {
        ...user,
        tier: pricing[user.tier],
      }
    : ({} as any);
  return <UserContext.Provider value={values}>{children}</UserContext.Provider>;
};
export const useUser = () => useContext(UserContext);

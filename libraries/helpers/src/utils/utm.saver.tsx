'use client';

import { FC, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { useFireEvents } from '@gitroom/helpers/utils/use.fire.events';

// Nothing about where a visitor came from is kept in the browser.
const UtmSaver: FC = () => {
  const query = useSearchParams();
  const fireEvents = useFireEvents();

  useEffect(() => {
    if (query.get('check')) {
      fireEvents('purchase');
    }
  }, []);

  return <></>;
};

// The campaign tag of the page that is open now, if it has one.
export const useUtmUrl = () => {
  const query = useSearchParams();
  return query.get('utm_source') || query.get('utm') || query.get('ref') || '';
};
export default UtmSaver;

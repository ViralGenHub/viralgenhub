import 'reflect-metadata';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { BillingSubscribeDto } from './billing.subscribe.dto';

const errors = (billing: string) =>
  validate(plainToInstance(BillingSubscribeDto, { period: 'MONTHLY', billing }));

describe('BillingSubscribeDto', () => {
  it('accepts the sold paid plans', async () => {
    expect(await errors('STANDARD')).toHaveLength(0);
    expect(await errors('TEAM')).toHaveLength(0);
  });
  it('refuses In-house (ULTIMATE) and PRO', async () => {
    expect(await errors('ULTIMATE')).not.toHaveLength(0);
    expect(await errors('PRO')).not.toHaveLength(0);
  });
});

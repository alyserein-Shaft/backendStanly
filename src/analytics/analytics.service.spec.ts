import { AnalyticsService } from './analytics.service';
import { PrismaService } from '../prisma/prisma.service';

describe('AnalyticsService', () => {
  const buildService = () => {
    const bookingCountMock = jest.fn().mockResolvedValue(0);
    const paymentCountMock = jest.fn().mockResolvedValue(0);
    const queryRawMock = jest
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ hours: '1.5' }]);

    const prismaMock = {
      booking: { count: bookingCountMock },
      payment: { count: paymentCountMock },
      $queryRaw: queryRawMock,
    } as unknown as PrismaService;

    return {
      service: new AnalyticsService(prismaMock),
      queryRawMock,
    };
  };

  it('uses newStatus column when computing confirmation hours', async () => {
    const { service, queryRawMock } = buildService();

    await service.getPerformance();

    expect(queryRawMock).toHaveBeenCalledTimes(2);
    const confirmationCall = queryRawMock.mock.calls[1];
    const [strings] = confirmationCall;
    const sql = Array.isArray(strings) ? strings.join('') : String(strings);

    expect(sql).toContain('bsh."newStatus" = \'PENDING_PAYMENT\'');
    expect(sql).toContain('bsh."newStatus" = \'CONFIRMED\'');
  });
});

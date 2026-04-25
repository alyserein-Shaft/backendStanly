import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { User } from '@prisma/client';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';

interface IssueResult {
  token: string;
  expiresAt: Date;
}

@Injectable()
export class EmailVerificationService {
  private readonly ttlHours: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {
    const ttl = Number(this.configService.get('EMAIL_VERIFICATION_TTL_HOURS') ?? 48);
    this.ttlHours = Number.isFinite(ttl) && ttl > 0 ? ttl : 48;
  }

  async issueForUser(userId: string): Promise<IssueResult> {
    await this.delegate.deleteMany({ where: { userId } });

    const token = randomBytes(32).toString('hex');
    const tokenHash = this.hashToken(token);
    const expiresAt = new Date(Date.now() + this.ttlHours * 60 * 60 * 1000);

    await this.delegate.create({
      data: {
        userId,
        tokenHash,
        expiresAt,
      },
    });

    return { token, expiresAt };
  }

  async consume(rawToken: string): Promise<User> {
    const tokenHash = this.hashToken(rawToken);
    const record = await this.delegate.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!record || record.consumedAt || record.expiresAt < new Date()) {
      throw new UnauthorizedException('Verification token is invalid or has expired.');
    }

    await this.prisma.$transaction([
      this.delegate.update({
        where: { id: record.id },
        data: { consumedAt: new Date() },
      }),
      this.delegate.deleteMany({
        where: {
          userId: record.userId,
          NOT: { id: record.id },
        },
      }),
    ]);

    return record.user;
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private get delegate() {
    return (this.prisma as unknown as { emailVerificationToken: any }).emailVerificationToken;
  }
}

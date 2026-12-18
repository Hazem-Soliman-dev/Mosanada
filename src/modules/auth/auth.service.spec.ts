import {
  ConflictException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service';
import { LedgerService } from '../accounting/ledger.service';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  describe('register', () => {
    it('normalizes email, creates tenant + admin user, seeds CoA, and signs JWT', async () => {
      const tx = {
        tenant: {
          create: jest
            .fn()
            .mockResolvedValue({ id: 'tenant-1', name: 'Acme Corp' }),
        },
        user: {
          create: jest.fn().mockResolvedValue({
            id: 'user-1',
            tenantId: 'tenant-1',
            email: 'admin@acme.com',
            role: Role.ADMIN,
          }),
        },
        account: { createMany: jest.fn().mockResolvedValue({ count: 4 }) },
      };

      const prisma = {
        user: { findFirst: jest.fn().mockResolvedValue(null) },
        $transaction: jest.fn((cb: (client: typeof tx) => Promise<unknown>) =>
          cb(tx),
        ),
      } as unknown as PrismaService;

      const jwtService = {
        sign: jest.fn().mockReturnValue('signed-jwt'),
      } as unknown as JwtService;

      const ledgerService = new LedgerService();
      const seedSpy = jest.spyOn(ledgerService, 'seedDefaultAccounts');

      const service = new AuthService(prisma, jwtService, ledgerService);
      const result = await service.register({
        companyName: 'Acme Corp',
        email: ' Admin@Acme.COM ',
        password: 'StrongPassword123!',
      });

      expect(seedSpy).toHaveBeenCalledWith(tx, 'tenant-1');
      expect(result).toEqual({
        access_token: 'signed-jwt',
        userId: 'user-1',
        tenantId: 'tenant-1',
        role: Role.ADMIN,
      });
    });

    it('rejects duplicate email registration with ConflictException', async () => {
      const prisma = {
        user: { findFirst: jest.fn().mockResolvedValue({ id: 'existing' }) },
      } as unknown as PrismaService;

      const service = new AuthService(
        prisma,
        {} as JwtService,
        new LedgerService(),
      );

      await expect(
        service.register({
          companyName: 'Acme',
          email: 'admin@acme.com',
          password: 'Password123!',
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('login', () => {
    it('returns JWT on valid credentials and throws UnauthorizedException on invalid', async () => {
      const passwordHash = await bcrypt.hash('StrongPass123!', 10);
      const prisma = {
        user: {
          findFirst: jest
            .fn()
            .mockResolvedValueOnce({
              id: 'user-1',
              tenantId: 'tenant-1',
              email: 'admin@acme.com',
              password: passwordHash,
              role: Role.ADMIN,
            })
            .mockResolvedValueOnce({
              id: 'user-1',
              tenantId: 'tenant-1',
              email: 'admin@acme.com',
              password: passwordHash,
              role: Role.ADMIN,
            })
            .mockResolvedValueOnce(null),
        },
      } as unknown as PrismaService;

      const jwtService = {
        sign: jest.fn().mockReturnValue('signed-jwt'),
      } as unknown as JwtService;

      const service = new AuthService(prisma, jwtService, new LedgerService());

      const ok = await service.login({
        email: 'ADMIN@ACME.COM',
        password: 'StrongPass123!',
      });
      expect(ok.access_token).toBe('signed-jwt');

      await expect(
        service.login({
          email: 'admin@acme.com',
          password: 'WrongPassword',
        }),
      ).rejects.toThrow(UnauthorizedException);

      await expect(
        service.login({
          email: 'unknown@acme.com',
          password: 'StrongPass123!',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('getProfile', () => {
    it('returns user profile without password and throws 404 when missing', async () => {
      const createdAt = new Date('2026-01-01T00:00:00.000Z');
      const prisma = {
        user: {
          findFirst: jest
            .fn()
            .mockResolvedValueOnce({
              id: 'user-1',
              email: 'admin@acme.com',
              role: Role.ADMIN,
              createdAt,
              tenant: { id: 'tenant-1', name: 'Acme Corp' },
            })
            .mockResolvedValueOnce(null),
        },
      } as unknown as PrismaService;

      const service = new AuthService(
        prisma,
        {} as JwtService,
        new LedgerService(),
      );

      const profile = await service.getProfile('user-1', 'tenant-1');
      expect(profile).toEqual({
        userId: 'user-1',
        email: 'admin@acme.com',
        role: Role.ADMIN,
        createdAt,
        tenant: { id: 'tenant-1', name: 'Acme Corp' },
      });

      await expect(service.getProfile('missing', 'tenant-1')).rejects.toThrow(
        NotFoundException,
      );
    });
  });
});

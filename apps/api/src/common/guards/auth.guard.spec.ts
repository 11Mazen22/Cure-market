import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { SupabaseAuthService } from '../../auth/supabase-auth.service';
import { AuthGuard } from './auth.guard';

describe('AuthGuard', () => {
  const authenticateAccessToken = jest.fn();
  const guard = new AuthGuard({ authenticateAccessToken } as unknown as SupabaseAuthService);

  function context(authorization?: string) {
    const request = { headers: { authorization }, user: undefined as unknown };
    return {
      request,
      executionContext: {
        switchToHttp: () => ({ getRequest: () => request }),
      } as ExecutionContext,
    };
  }

  beforeEach(() => authenticateAccessToken.mockReset());

  it('rejects requests without a bearer token before calling Supabase', async () => {
    const { executionContext } = context();
    await expect(guard.canActivate(executionContext)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(authenticateAccessToken).not.toHaveBeenCalled();
  });

  it('rejects an invalid or expired token', async () => {
    const { executionContext } = context('Bearer invalid');
    authenticateAccessToken.mockRejectedValue(new UnauthorizedException('Invalid or expired token'));
    await expect(guard.canActivate(executionContext)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(authenticateAccessToken).toHaveBeenCalledWith('invalid');
  });

  it('sets the verified user and current database role for an authenticated request', async () => {
    const { request, executionContext } = context('Bearer valid');
    authenticateAccessToken.mockResolvedValue({
      userId: 'user-1',
      profile: { role: 'pharmacist', driverProfile: null },
    });

    await expect(guard.canActivate(executionContext)).resolves.toBe(true);
    expect(request.user).toEqual({
      userId: 'user-1',
      id: 'user-1',
      role: 'pharmacist',
      profile: { role: 'pharmacist', driverProfile: null },
      driverProfile: null,
    });
  });
});

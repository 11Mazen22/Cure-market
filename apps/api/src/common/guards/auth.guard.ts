import { Injectable, CanActivate, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { SupabaseAuthService } from '../../auth/supabase-auth.service';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly authService: SupabaseAuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const [scheme, token] = (request.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('Invalid authorization header format');
    }

    const authenticated = await this.authService.authenticateAccessToken(token);
    request.user = {
      userId: authenticated.userId,
      id: authenticated.userId,
      role: authenticated.profile.role,
      profile: authenticated.profile,
      driverProfile: authenticated.profile.driverProfile,
    };
    return true;
  }
}

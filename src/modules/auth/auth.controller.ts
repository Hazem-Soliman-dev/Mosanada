import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  CurrentUser,
  type JwtPayload,
} from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { ApiStandardErrors } from '../../common/swagger/api-responses.decorator';
import { AuthService } from './auth.service';
import {
  AuthResponseDto,
  CurrentUserProfileDto,
  LoginDto,
  RegisterDto,
} from './dto/auth.dto';

@ApiTags('Auth')
@Controller('api/auth')
export class AuthController {
  constructor(private authService: AuthService) {}

  @Post('register')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({
    summary: 'Register a new tenant',
    description:
      'Creates a new tenant, admin user, and seeds the chart of accounts. Returns a JWT token.',
  })
  @ApiBody({ type: RegisterDto })
  @ApiResponse({
    status: 201,
    description: 'Tenant registered successfully',
    type: AuthResponseDto,
  })
  @ApiStandardErrors({ auth: false, conflict: true, rateLimited: true })
  async register(@Body() dto: RegisterDto): Promise<AuthResponseDto> {
    return this.authService.register(dto);
  }

  @Post('login')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Login',
    description:
      'Authenticates a user and returns a JWT token with userId, tenantId, and role.',
  })
  @ApiBody({ type: LoginDto })
  @ApiResponse({
    status: 200,
    description: 'Login successful',
    type: AuthResponseDto,
  })
  @ApiStandardErrors({ auth: true, rateLimited: true })
  async login(@Body() dto: LoginDto): Promise<AuthResponseDto> {
    return this.authService.login(dto);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Get current user profile',
    description: 'Returns the authenticated user profile and tenant summary.',
  })
  @ApiResponse({
    status: 200,
    description: 'Authenticated user profile',
    type: CurrentUserProfileDto,
  })
  @ApiStandardErrors({ auth: true, notFound: true, badRequest: false })
  async me(@CurrentUser() user: JwtPayload): Promise<CurrentUserProfileDto> {
    return this.authService.getProfile(user.userId, user.tenantId);
  }
}

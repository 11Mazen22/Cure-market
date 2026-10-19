import {
  Controller,
  Post,
  Get,
  Patch,
  Body,
  UseGuards,
  Request,
  HttpCode,
  HttpStatus,
  UseInterceptors,
  UploadedFile,
  Param,
  BadRequestException,
  GoneException,
  Query,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { DriverAuthService } from './driver-auth.service';
import { DriverProfileService } from './driver-profile.service';
import { DriverLocationService } from './driver-location.service';
import { DriverOrdersService } from './driver-orders.service';
import { DriverRoutingService } from './driver-routing.service';
import { FileUploadService } from './file-upload.service';
import {
  RegisterDriverDto,
  LoginDriverDto,
  UpdateDriverProfileDto,
  LocationUpdateDto,
} from './dto';
import { DriverAuthGuard } from './guards/driver-auth.guard';

@Controller('driver')
export class DriverController {
  constructor(
    private readonly authService: DriverAuthService,
    private readonly profileService: DriverProfileService,
    private readonly locationService: DriverLocationService,
    private readonly ordersService: DriverOrdersService,
    private readonly routingService: DriverRoutingService,
    private readonly fileUploadService: FileUploadService,
  ) {}

  // ─── Auth ────────────────────────────────────────────────────────────────

  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  async register(@Body() dto: RegisterDriverDto) {
    return this.authService.register(dto);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body() dto: LoginDriverDto) {
    return this.authService.login(dto);
  }

  // ─── Profile ─────────────────────────────────────────────────────────────

  @Get('profile')
  @UseGuards(DriverAuthGuard)
  async getProfile(@Request() req: any) {
    return this.profileService.getProfile(req.user.userId);
  }

  @Patch('profile')
  @UseGuards(DriverAuthGuard)
  async updateProfile(@Request() req: any, @Body() dto: UpdateDriverProfileDto) {
    return this.profileService.updateProfile(req.user.userId, dto);
  }

  @Get('statistics')
  @UseGuards(DriverAuthGuard)
  async getStatistics(@Request() req: any) {
    return this.profileService.getStatistics(req.user.userId);
  }

  // ─── Status ───────────────────────────────────────────────────────────────

  @Post('status/online')
  @UseGuards(DriverAuthGuard)
  async goOnline(@Request() req: any) {
    this.locationService.resetDriverFilter(req.user.driverProfile?.id);
    return this.profileService.updateOnlineStatus(req.user.userId, true);
  }

  @Post('status/offline')
  @UseGuards(DriverAuthGuard)
  async goOffline(@Request() req: any) {
    this.locationService.cleanupDriverTracking(req.user.driverProfile?.id);
    return this.profileService.updateOnlineStatus(req.user.userId, false);
  }

  // ─── Location ─────────────────────────────────────────────────────────────

  @Post('location')
  @UseGuards(DriverAuthGuard)
  @HttpCode(HttpStatus.OK)
  async updateLocation(@Request() req: any, @Body() dto: LocationUpdateDto) {
    return this.locationService.updateLocation(req.user.userId, dto);
  }

  @Get('location/current')
  @UseGuards(DriverAuthGuard)
  async getCurrentLocation(@Request() req: any) {
    return this.locationService.getCurrentLocation(req.user.userId);
  }

  @Get('location/history')
  @UseGuards(DriverAuthGuard)
  async getLocationHistory(@Request() req: any, @Query('limit') limit?: string) {
    return this.locationService.getLocationHistory(
      req.user.userId,
      limit ? parseInt(limit, 10) : 50,
    );
  }

  @Get('route')
  @UseGuards(DriverAuthGuard)
  async getRoute(
    @Query('originLat') originLat: string,
    @Query('originLng') originLng: string,
    @Query('destinationLat') destinationLat: string,
    @Query('destinationLng') destinationLng: string,
  ) {
    const values = [originLat, originLng, destinationLat, destinationLng].map(Number);
    if (values.some((value) => !Number.isFinite(value))) {
      throw new BadRequestException('Invalid route coordinates');
    }

    const [originLatitude, originLongitude, destinationLatitude, destinationLongitude] = values;
    return this.routingService.route(
      { latitude: originLatitude, longitude: originLongitude },
      { latitude: destinationLatitude, longitude: destinationLongitude },
    );
  }

  // ─── Documents ────────────────────────────────────────────────────────────

  @Post('documents/upload/:type')
  @UseGuards(DriverAuthGuard)
  @UseInterceptors(FileInterceptor('file'))
  async uploadDocument(
    @Request() req: any,
    @Param('type') type: string,
    @UploadedFile() file: any,
  ) {
    const allowed = ['license', 'id', 'vehicle', 'insurance'];
    if (!allowed.includes(type)) throw new BadRequestException('Invalid document type');
    if (!file) throw new BadRequestException('No file provided');

    const fileUrl = await this.fileUploadService.uploadDriverDocument(
      req.user.driverProfile?.id ?? req.user.userId,
      file,
      type as any,
    );

    const update: UpdateDriverProfileDto = {};
    if (type === 'license')   update.licensePhotoUrl   = fileUrl;
    if (type === 'id')        update.idPhotoUrl         = fileUrl;
    if (type === 'vehicle')   update.vehiclePhotoUrl    = fileUrl;
    if (type === 'insurance') update.insurancePhotoUrl  = fileUrl;

    await this.profileService.updateProfile(req.user.userId, update);
    return { message: `${type} document uploaded`, fileUrl, type };
  }

  // ─── Orders ───────────────────────────────────────────────────────────────

  @Get('orders/available')
  @UseGuards(DriverAuthGuard)
  async getAvailableOrders(@Request() req: any) {
    return this.ordersService.getAvailableOrders(req.user.userId);
  }

  @Get('orders/active')
  @UseGuards(DriverAuthGuard)
  async getActiveDelivery(@Request() req: any) {
    return this.ordersService.getActiveDelivery(req.user.userId);
  }

  @Get('orders/history')
  @UseGuards(DriverAuthGuard)
  async getDeliveryHistory(
    @Request() req: any,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.ordersService.getDeliveryHistory(
      req.user.userId,
      page  ? parseInt(page,  10) : 1,
      limit ? parseInt(limit, 10) : 20,
    );
  }

  @Post('orders/:orderId/accept')
  @UseGuards(DriverAuthGuard)
  @HttpCode(HttpStatus.OK)
  acceptOrder() {
    throw new GoneException('This legacy driver lifecycle endpoint is retired. Update to the current driver app.');
  }

  @Post('orders/:orderId/reject')
  @UseGuards(DriverAuthGuard)
  @HttpCode(HttpStatus.OK)
  rejectOrder() {
    throw new GoneException('This legacy driver lifecycle endpoint is retired. Update to the current driver app.');
  }

  @Post('orders/:orderId/en-route-pickup')
  @UseGuards(DriverAuthGuard)
  @HttpCode(HttpStatus.OK)
  enRouteToPickup() {
    throw new GoneException('This legacy driver lifecycle endpoint is retired. Update to the current driver app.');
  }

  @Post('orders/:orderId/arrived-pharmacy')
  @UseGuards(DriverAuthGuard)
  @HttpCode(HttpStatus.OK)
  arrivedPharmacy() {
    throw new GoneException('This legacy driver lifecycle endpoint is retired. Update to the current driver app.');
  }

  @Post('orders/:orderId/picked-up')
  @UseGuards(DriverAuthGuard)
  @HttpCode(HttpStatus.OK)
  pickedUp() {
    throw new GoneException('This legacy driver lifecycle endpoint is retired. Update to the current driver app.');
  }

  @Post('orders/:orderId/en-route-customer')
  @UseGuards(DriverAuthGuard)
  @HttpCode(HttpStatus.OK)
  enRouteToCustomer() {
    throw new GoneException('This legacy driver lifecycle endpoint is retired. Update to the current driver app.');
  }

  @Post('orders/:orderId/arrived-customer')
  @UseGuards(DriverAuthGuard)
  @HttpCode(HttpStatus.OK)
  arrivedCustomer() {
    throw new GoneException('This legacy driver lifecycle endpoint is retired. Update to the current driver app.');
  }

  @Post('orders/:orderId/complete')
  @UseGuards(DriverAuthGuard)
  @HttpCode(HttpStatus.OK)
  completeDelivery() {
    throw new GoneException('This legacy driver lifecycle endpoint is retired. Update to the current driver app.');
  }
}

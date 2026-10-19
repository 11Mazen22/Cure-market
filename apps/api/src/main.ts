import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { ApiResponseInterceptor } from "./common/api-response.interceptor";
import { HttpExceptionFilter } from "./common/http-exception.filter";
import { RateLimitMiddleware } from "./common/rate-limit.middleware";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Explicit CORS — Railway's proxy drops the header when cors:true is passed
  // to NestFactory.create, so we call enableCors() instead which attaches a
  // proper Express middleware that handles OPTIONS preflight correctly.
  // Allowed browser origins for the merchant deployment. Set CORS_ORIGINS to a
  // comma-separated list of the merchant's site origins (for example
  // "https://shop.example.com,https://www.example.com"). Localhost is always
  // allowed for local development.
  const configuredOrigins = (process.env.CORS_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.enableCors({
    origin: [
      ...configuredOrigins,
      // Allow all localhost ports for local development
      /^http:\/\/localhost(:\d+)?$/,
      /^http:\/\/127\.0\.0\.1(:\d+)?$/,
    ],
    methods: ["GET", "HEAD", "PUT", "PATCH", "POST", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "Accept", "x-request-id"],
    credentials: true,
    // Cache preflight response for 24 hours to reduce OPTIONS round-trips
    maxAge: 86400,
  });

  app.useGlobalInterceptors(new ApiResponseInterceptor());
  app.useGlobalFilters(new HttpExceptionFilter());
  app.use(new RateLimitMiddleware().use.bind(new RateLimitMiddleware()));

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port, "0.0.0.0");
  console.log(`Application is running on: http://0.0.0.0:${port}`);
}

bootstrap().catch((error) => {
  // eslint-disable-next-line no-console
  console.error(error);
  process.exit(1);
});


import { env } from "@event-ticketing-platform/env/server";
import { NestFactory } from "@nestjs/core";
import "reflect-metadata";

import { AppModule } from "./app.module";
import { SeatMapGateway } from "./events/seat-map.gateway";

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    rawBody: true,
  });

  app.enableCors({
    origin: env.CORS_ORIGIN,
    methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "Idempotency-Key"],
  });

  await app.listen(3000);

  app.get(SeatMapGateway).attach(app.getHttpServer());

  console.log("Server is running on http://localhost:3000");
  console.log("Seat-map WebSocket: ws://localhost:3000/ws/seat-map");
}

bootstrap();

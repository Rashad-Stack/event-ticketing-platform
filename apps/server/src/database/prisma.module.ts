import prisma from "@event-ticketing-platform/db";
import { Global, Module } from "@nestjs/common";
import { PrismaService } from "./prisma.service";

@Global()
@Module({
  providers: [
    {
      provide: "PRISMA",
      useValue: prisma,
    },
    PrismaService,
  ],
  exports: [PrismaService],
})
export class PrismaModule {}
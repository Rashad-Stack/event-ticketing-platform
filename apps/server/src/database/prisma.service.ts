import prisma from "@event-ticketing-platform/db";
import type {
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { Inject, Injectable } from "@nestjs/common";

@Injectable()
export class PrismaService implements OnModuleInit, OnModuleDestroy {
  constructor(
    @Inject("PRISMA")
    public readonly client: typeof prisma,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.client.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.$disconnect();
  }
}
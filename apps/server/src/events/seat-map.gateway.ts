import { Injectable, Logger } from "@nestjs/common";
import type { Server as HttpServer } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { verifyAccessToken } from "../auth/jwt.util";
import { EventsService } from "./events.service";

type SeatMapClient = {
  socket: WebSocket;
  ready: boolean;
  pendingMessages: string[];
};

@Injectable()
export class SeatMapGateway {
  private readonly logger = new Logger(SeatMapGateway.name);
  private readonly clients = new Map<string, Set<SeatMapClient>>();
  private readonly versions = new Map<string, number>();
  private readonly wss = new WebSocketServer({ noServer: true });

  constructor(private readonly eventsService: EventsService) { }

  attach(server: HttpServer): void {
    server.on("upgrade", (request, socket, head) => {
      let url: URL;

      try {
        url = new URL(request.url ?? "/", "http://localhost");
      } catch {
        socket.destroy();
        return;
      }

      if (url.pathname !== "/ws/seat-map") {
        socket.destroy();
        return;
      }

      const token = url.searchParams.get("token");
      const eventId = url.searchParams.get("eventId");

      if (!token || !eventId) {
        socket.destroy();
        return;
      }

      let user;

      try {
        user = verifyAccessToken(token);
      } catch {
        socket.destroy();
        return;
      }

      if (!user.sub) {
        socket.destroy();
        return;
      }

      this.wss.handleUpgrade(request, socket, head, (ws) => {
        void this.handleConnection(ws, eventId);
      });
    });

    this.logger.log("Seat-map WebSocket endpoint attached");
  }

  publishSeatMapChanged(eventId: string, changedSeatIds: string[]): void {
    const version = (this.versions.get(eventId) ?? 0) + 1;
    this.versions.set(eventId, version);

    const message = JSON.stringify({
      type: "seat-map-updated",
      eventId,
      version,
      changedSeatIds,
    });

    for (const client of this.clients.get(eventId) ?? []) {
      if (client.socket.readyState !== WebSocket.OPEN) continue;

      if (client.ready) {
        client.socket.send(message);
      } else {
        client.pendingMessages.push(message);
      }
    }
  }

  private async handleConnection(
    socket: WebSocket,
    eventId: string,
  ): Promise<void> {
    const client: SeatMapClient = {
      socket,
      ready: false,
      pendingMessages: [],
    };

    const eventClients = this.clients.get(eventId) ?? new Set();
    eventClients.add(client);
    this.clients.set(eventId, eventClients);

    socket.on("close", () => {
      eventClients.delete(client);

      if (eventClients.size === 0) {
        this.clients.delete(eventId);
      }
    });

    socket.on("error", (error) => {
      this.logger.warn(`Seat-map socket error: ${error.message}`);
    });

    try {
      const snapshot = await this.eventsService.findEventById(eventId);

      if (socket.readyState !== WebSocket.OPEN) return;

      socket.send(
        JSON.stringify({
          type: "snapshot",
          eventId,
          version: this.versions.get(eventId) ?? 0,
          data: snapshot,
        }),
      );

      client.ready = true;

      for (const message of client.pendingMessages) {
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(message);
        }
      }

      client.pendingMessages = [];
    } catch {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(
          JSON.stringify({
            type: "error",
            message: "Unable to load this event's seat map",
          }),
        );
        socket.close(1008, "Invalid event");
      }
    }
  }
}

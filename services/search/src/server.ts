import { jwtSecret, staffFromAuthorization } from "@lumen/auth";
import { searchOperations, type HotelState } from "@lumen/domain";
import { createApp, sendJson, type RequestHandler } from "@lumen/http";
import type http from "node:http";

export interface StateReader {
  read(): HotelState | Promise<HotelState>;
}

export function createSearchServer(store: StateReader, options?: { secret?: string }): http.Server {
  const secret = options?.secret ?? jwtSecret();
  const handle: RequestHandler = async (req, res, url) => {
    if (url.pathname === "/health") {
      const state = await store.read();
      sendJson(res, 200, { ok: true, service: "search", businessDate: state.businessDate });
      return;
    }
    const staff = staffFromAuthorization(req.headers.authorization, secret);
    if (!staff) {
      sendJson(res, 401, { ok: false, message: "Sign in required." });
      return;
    }
    if (url.pathname === "/search") {
      const query = url.searchParams.get("q") ?? "";
      sendJson(res, 200, searchOperations(await store.read(), query));
      return;
    }
    sendJson(res, 404, { ok: false, message: "Not found." });
  };
  return createApp(handle);
}

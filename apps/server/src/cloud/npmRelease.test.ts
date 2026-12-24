import { expect, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as TestClock from "effect/testing/TestClock";
import * as NpmRelease from "./npmRelease.ts";

it.effect(
  "caches empty channels, retries failures and reads the selected tag's migration head",
  () =>
    Effect.gen(function* () {
      let calls = 0;
      const http = HttpClient.make((request) => {
        calls++;
        expect(request.headers.accept).toBe("application/vnd.github+json");
        expect(request.url).toContain("/repos/yinyajiang/t3code/");
        const response = (data: unknown, status = 200) =>
          Effect.succeed(HttpClientResponse.fromWeb(request, Response.json(data, { status })));
        if (calls === 1) return response([{ tag_name: "v1.0.0-nightly.20260101.1" }]);
        if (calls === 2) return response({}, 403);
        if (calls === 3) return response([{ tag_name: "v1.0.0" }]);
        expect(request.url).toContain("ref=refs/tags/v1.0.0");
        return response([{ name: "003_First.ts" }, { name: "012_Last.ts" }]);
      });
      const service = yield* NpmRelease.make().pipe(
        Effect.provideService(HttpClient.HttpClient, http),
        Effect.provideService(HostProcess.Environment, {}),
      );
      const check = service.get({ spec: "latest" });
      expect(yield* check).toBeNull();
      expect(yield* check).toBeNull();
      expect(calls).toBe(1);
      yield* TestClock.adjust("61 seconds");
      expect((yield* Effect.flip(check))._tag).toBe("ServerNpmReleaseError");
      expect(yield* check).toEqual({ version: "1.0.0", databaseMigration: 12 });
      expect(yield* check).toEqual({ version: "1.0.0", databaseMigration: 12 });
      expect(calls).toBe(4);
    }),
);

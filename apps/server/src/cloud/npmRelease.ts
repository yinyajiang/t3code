import {
  ServerNpmReleaseError,
  ServerNpmReleaseInput,
  type ServerNpmRelease,
} from "@t3tools/contracts/server";
import * as HostProcess from "@t3tools/shared/HostProcess";
import {
  RELEASE_REPOSITORY,
  cliReleaseIndexPageUrl,
  newestCliReleaseVersion,
} from "@t3tools/shared/cliRelease";
import * as Cache from "effect/Cache";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

const decodeIndex = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Array(
      Schema.Struct({ tag_name: Schema.String, draft: Schema.optional(Schema.Boolean) }),
    ),
  ),
);
const decodeFiles = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Array(Schema.Struct({ name: Schema.String }))),
);
const decodeInput = Schema.decodeUnknownEffect(ServerNpmReleaseInput);

export class NpmRelease extends Context.Service<
  NpmRelease,
  {
    readonly get: (
      input: ServerNpmReleaseInput,
    ) => Effect.Effect<ServerNpmRelease | null, ServerNpmReleaseError>;
  }
>()("t3/cloud/npmRelease") {}

export const make = Effect.fn("NpmRelease.make")(function* () {
  const http = yield* HttpClient.HttpClient;
  const env = yield* HostProcess.Environment;
  const token = env.GH_TOKEN?.trim() || env.GITHUB_TOKEN?.trim();
  const get = Effect.fn("NpmRelease.github")(function* (url: string) {
    const request = HttpClientRequest.get(url).pipe(
      HttpClientRequest.setHeader("Accept", "application/vnd.github+json"),
    );
    return yield* http
      .execute(
        token ? HttpClientRequest.setHeader(request, "Authorization", "Bearer " + token) : request,
      )
      .pipe(
        Effect.flatMap(HttpClientResponse.filterStatusOk),
        Effect.flatMap((response) => response.text),
        Effect.timeout(Duration.seconds(15)),
      );
  });
  const lookupError = new ServerNpmReleaseError({
    reason: "Could not check GitHub releases. Check the connection.",
  });
  const lookup = Effect.fn("NpmRelease.lookup")(
    function* (spec: string) {
      if (spec !== "latest" && spec !== "nightly") return null;
      const channel = spec === "latest" ? "stable" : "nightly";
      for (let page = 1; page <= 10; page++) {
        const releases = yield* decodeIndex(yield* get(cliReleaseIndexPageUrl(page, 100)));
        const version = newestCliReleaseVersion(releases, channel);
        if (!version) {
          if (releases.length < 100) return null;
          continue;
        }
        // Track switches need the migration head before staging. Match build-npm-launcher's tag snapshot.
        const url =
          "https://api.github.com/repos/" +
          RELEASE_REPOSITORY +
          "/contents/apps/server/src/persistence/Migrations?ref=refs/tags/v" +
          encodeURIComponent(version);
        const entries = yield* decodeFiles(yield* get(url));
        const ids = entries.flatMap(({ name }) => {
          const id = /^(\d+)_\w+\.ts$/.exec(name)?.[1];
          return id ? [Number(id)] : [];
        });
        return {
          version,
          ...(ids.length && entries.length < 1000 ? { databaseMigration: Math.max(...ids) } : {}),
        };
      }
      return null;
    },
    Effect.tapError((error) => Effect.logInfo("GitHub release lookup failed", { tag: error._tag })),
    Effect.mapError(() => lookupError),
  );
  const cache = yield* Cache.makeWith(lookup, {
    capacity: 4,
    timeToLive: (exit) => (Exit.isSuccess(exit) ? Duration.minutes(1) : Duration.zero),
  });
  return NpmRelease.of({
    get: Effect.fn("NpmRelease.get")(function* (input) {
      const { spec } = yield* decodeInput(input).pipe(
        Effect.mapError(
          // oxlint-disable-next-line t3code/require-error-cause -- RPC wire error with no cause field; the reason already names the invalid input
          () => new ServerNpmReleaseError({ reason: "Invalid release version or track." }),
        ),
      );
      return yield* Cache.get(cache, spec);
    }),
  });
});

export const layer = Layer.effect(NpmRelease, make());

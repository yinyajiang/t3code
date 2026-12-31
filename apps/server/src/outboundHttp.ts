// oxlint-disable-next-line effecttsgo/node-builtin-import -- Effect Crypto has no X.509 parser.
import * as NodeCrypto from "node:crypto";
import * as NodeModule from "node:module";
import * as NodeNet from "node:net";
import * as NodeTls from "node:tls";

import type { DesktopProxy } from "@t3tools/contracts/desktopBootstrap";
import { setProviderCommandProxy } from "@t3tools/provider-core/server/instanceEnvironment";
import { isPrivateNetworkHost } from "@t3tools/shared/hostClassification";
import type * as Undici from "undici";

// undici is external to the CLI bundle; Node single-executables can load it from disk only with require.
const requireUndici = NodeModule.createRequire(import.meta.url);
export const loadUndici = () => {
  // Undici 8 replaces Node 22/24's legacy dispatcher on first import, including --use-env-proxy.
  const legacy: unknown = Reflect.get(globalThis, Symbol.for("undici.globalDispatcher.1"));
  const undici = requireUndici("undici") as typeof Undici;
  if (legacy?.constructor.name === "EnvHttpProxyAgent" && !usesEnvProxy(undici)) {
    undici.setGlobalDispatcher(makeHttp1Dispatcher(undici, {}, {}));
  }
  return undici;
};

/** Node 26 bundles h2-capable undici 8; Electron stays on HTTP/1.1 with 7. */
export const builtinFetchUsesHttp2 = (bundledUndiciVersion: string | undefined) =>
  Number.parseInt(bundledUndiciVersion ?? "", 10) >= 8;

// Node's agent comes from its internal undici copy, so instanceof against the npm class is false.
const usesEnvProxy = (undici: typeof Undici) =>
  undici.getGlobalDispatcher().constructor.name === "EnvHttpProxyAgent";

/**
 * A dispatcher on HTTP/1.1 that uses the proxy settings of --use-env-proxy / NODE_USE_ENV_PROXY
 * when fetch does. `connect` reaches only connections made from here, never a proxy's side.
 */
export function makeHttp1Dispatcher(
  undici: typeof Undici,
  options: Pick<Undici.EnvHttpProxyAgent.Options, "connect"> = {},
  proxy: Undici.EnvHttpProxyAgent.Options | undefined = usesEnvProxy(undici) ? {} : undefined,
): Undici.Dispatcher {
  if (proxy)
    return new undici.EnvHttpProxyAgent({
      ...proxy,
      ...options,
      allowH2: false,
      clientFactory: (origin) => new undici.Pool(origin, { allowH2: false, connect: {} }),
    });
  const direct = new undici.Agent({ ...options, allowH2: false });
  if (!serverAgents) return direct;
  const { http, https } = serverAgents;
  return direct.compose((dispatch) => (request, handler) => {
    const url = request.origin && new URL(request.origin);
    if (!url || isPrivateNetworkHost(url.hostname)) return dispatch(request, handler);
    const agent = url.protocol === "https:" ? https : url.protocol === "http:" ? http : undefined;
    return agent ? agent.dispatch(request, handler) : dispatch(request, handler);
  });
}

// Shared by global fetch and peer dispatchers. Closing a peer must not close the proxy pools.
let serverAgents:
  | { http: Undici.Dispatcher | undefined; https: Undici.Dispatcher | undefined; noProxy?: string }
  | undefined;

// A standalone service has no Electron session. Apply only its own proxy variables,
// without exporting them to other processes or sending private peer traffic through them.
export function installServerEnvironmentProxy(env: NodeJS.ProcessEnv): void {
  if (env.NODE_USE_ENV_PROXY === "0") return;
  const httpProxy = env.http_proxy ?? env.HTTP_PROXY ?? "";
  const httpsProxy = env.https_proxy ?? env.HTTPS_PROXY ?? "";
  if (!httpProxy && !httpsProxy) return;
  const undici = loadUndici();
  if (usesEnvProxy(undici)) return;
  const noProxy = env.no_proxy ?? env.NO_PROXY ?? "";
  const agent = makeHttp1Dispatcher(undici, {}, { httpProxy, httpsProxy, noProxy });
  serverAgents = { http: agent, https: agent, noProxy };
  installHttp1FetchDispatcher();
}

/** Match the routes used by the desktop, service and Node environment dispatchers. */
export function usesDownloadProxy(url: string, env: NodeJS.ProcessEnv): boolean {
  const { hostname, port, protocol } = new URL(url);
  if (protocol !== "https:" || isPrivateNetworkHost(hostname)) return false;
  const undici = loadUndici();
  const fromEnv = usesEnvProxy(undici);
  if (fromEnv) {
    if (!(env.https_proxy ?? env.HTTPS_PROXY) && !(env.http_proxy ?? env.HTTP_PROXY)) return false;
  } else if (!serverAgents?.https) return false;
  const noProxy = fromEnv ? (env.no_proxy ?? env.NO_PROXY) : serverAgents?.noProxy;
  return !noProxy
    ?.toLowerCase()
    .split(/[\s,]+/)
    .some((entry) => {
      const [host, excludedPort] = entry.split(":");
      if (!host || (excludedPort && excludedPort !== (port || "443"))) return false;
      const suffix = host.replace(/^\*?\./, "").replace(/\.$/, "");
      return (
        host === "*" ||
        (hostname === suffix && !host.startsWith("*")) ||
        hostname.endsWith("." + suffix)
      );
    });
}

/** A request-local alternative that leaves the global dispatcher in place. */
export function makeDirectFetch() {
  const undici = loadUndici();
  const dispatcher = new undici.Agent({ allowH2: false });
  const fetch = ((input, init) =>
    undici.fetch(
      input as Undici.RequestInfo,
      { ...init, dispatcher } as Undici.RequestInit,
    )) as typeof globalThis.fetch;
  return { fetch, close: () => dispatcher.destroy() };
}

export function installDesktopSystemProxy(proxy: DesktopProxy, platform: NodeJS.Platform): void {
  const { httpProxy, httpsProxy } = proxy;
  const undici = loadUndici();
  if (usesEnvProxy(undici)) return;
  const makeAgent = (uri: string | undefined) =>
    uri
      ? new undici.ProxyAgent({
          uri,
          allowH2: false,
          clientFactory: (origin) => new undici.Pool(origin, { allowH2: false }),
        })
      : undefined;
  const http = makeAgent(httpProxy);
  const https = httpsProxy === httpProxy ? http : makeAgent(httpsProxy);
  setProviderCommandProxy(proxy, platform);
  serverAgents = http || https ? { http, https } : undefined;
  installHttp1FetchDispatcher();
}

/** Preserves the EnvHttpProxyAgent installed by --use-env-proxy / NODE_USE_ENV_PROXY. */
export function installHttp1FetchDispatcher(): void {
  const undici = loadUndici();
  undici.setGlobalDispatcher(makeHttp1Dispatcher(undici));
}

/** Avoids uncaught idle-timeout errors on h2 streams (https://github.com/nodejs/undici/issues/5936). */
export function keepOutboundFetchOnHttp1(): void {
  if (builtinFetchUsesHttp2(process.versions.undici)) installHttp1FetchDispatcher();
}

// @types/node does not declare setTypeOfService yet.
type TypeOfServiceSocket = {
  setTypeOfService?: (this: NodeNet.Socket, typeOfService: number) => NodeNet.Socket;
};

// Bundled undici calls this from a socket callback without catching. On macOS,
// EINVAL after a peer reset must not exit the server over an optional QoS hint.
export function ignoreMacosTypeOfServiceEinval(
  // oxlint-disable-next-line t3code/no-global-process-runtime -- Runs before ACP dispatch without loading the Effect graph.
  platform = process.platform,
  socketPrototype: TypeOfServiceSocket = NodeNet.Socket.prototype as TypeOfServiceSocket,
): void {
  if (platform !== "darwin") return;
  const setTypeOfService = socketPrototype.setTypeOfService;
  if (typeof setTypeOfService !== "function") return;
  socketPrototype.setTypeOfService = function (...args) {
    try {
      return setTypeOfService.apply(this, args);
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "EINVAL") return this;
      throw error;
    }
  };
}

type CaStore = {
  getCACertificates: typeof NodeTls.getCACertificates;
  setDefaultCACertificates: typeof NodeTls.setDefaultCACertificates;
};

/** Add the OS roots that a corporate proxy or private server may rely on. */
export function trustSystemCertificates(tls: CaStore = NodeTls): void {
  const current = tls.getCACertificates("default");
  // With --use-openssl-ca only NODE_EXTRA_CA_CERTS is enumerable. Replacing it drops OpenSSL roots.
  if (current.length <= tls.getCACertificates("extra").length) return;
  const known = new Set(current);
  // oxlint-disable-next-line effecttsgo/global-date -- TLS is configured before the CLI runtime starts.
  const now = Date.now();
  // An expired issuer in the trust store can shadow a valid chain sent by the server.
  const added = tls
    .getCACertificates("system")
    .filter(
      (cert) =>
        !known.has(cert) && new NodeCrypto.X509Certificate(cert).validToDate.getTime() > now,
    );
  if (added.length === 0) return;
  tls.setDefaultCACertificates([...current, ...added]);
}

/**
 * Node's 250 ms Happy Eyeballs attempt timeout abandons a working-but-slow IPv4
 * connect when IPv6 is advertised but unroutable, which broke the ACP registry
 * fetch. A larger `--network-family-autoselection-attempt-timeout` still wins.
 */
export function extendConnectionAttemptTimeout(): void {
  NodeNet.setDefaultAutoSelectFamilyAttemptTimeout(
    Math.max(NodeNet.getDefaultAutoSelectFamilyAttemptTimeout(), 1_000),
  );
}

import type { Session } from "electron";
import { describe, expect, it, vi } from "vitest";
import {
  isRemoteWorkspaceShellUrl,
  RemoteServerReachability,
  REMOTE_SERVER_UNREACHABLE_FAILURE_THRESHOLD,
  registerBundledWorkspaceShell,
  remoteWorkspaceShellUrl,
  resolveWorkspaceShellAsset
} from "../../src/main/workspace-shell-protocol.js";
import { REMOTE_MEDIA_DOWNLOAD_HEADER } from "../../src/main/remote-media-cache.js";
import { remotePartition, type RemoteWorkspaceProfile } from "../../src/shared/contracts.js";

const profileId = "11111111-1111-4111-8111-111111111111";
const profile: RemoteWorkspaceProfile = {
  id: profileId,
  name: "测试 Server",
  kind: "remote",
  origin: "https://server.example",
  partition: remotePartition(profileId),
  createdAt: "2026-08-24T00:00:00.000Z",
  lastUsedAt: null,
  capabilities: null
};

describe("Desktop 远端工作区网页壳协议", () => {
  const shellUrl = remoteWorkspaceShellUrl(profileId);
  const publicRoot = "/app/dist/public";

  it("按配置的连续失败次数标记远端不可达，并在下次成功时恢复", () => {
    const reachability = new RemoteServerReachability(2);

    expect(REMOTE_SERVER_UNREACHABLE_FAILURE_THRESHOLD).toBe(3);
    expect(reachability.recordNetworkFailure()).toBe(false);
    expect(reachability.recordNetworkFailure()).toBe(true);
    expect(reachability.recordNetworkFailure()).toBe(false);
    expect(reachability.recordSuccess()).toBe(true);
    expect(reachability.recordNetworkFailure()).toBe(false);
  });

  it("按 profile 隔离 app origin 并限制静态资源目录", () => {
    expect(shellUrl).toBe(`app://workspace-${profileId}/`);
    expect(isRemoteWorkspaceShellUrl(`${shellUrl}#view=shelf`, profileId)).toBe(true);
    expect(isRemoteWorkspaceShellUrl("app://workspace-22222222-2222-4222-8222-222222222222/", profileId)).toBe(false);
    expect(resolveWorkspaceShellAsset(shellUrl, profileId, publicRoot)).toEqual({
      path: "/app/dist/public/index.html",
      contentType: "text/html; charset=utf-8"
    });
    expect(resolveWorkspaceShellAsset(`${shellUrl}styles.css?v=1`, profileId, publicRoot)).toEqual({
      path: "/app/dist/public/styles.css",
      contentType: "text/css; charset=utf-8"
    });
  });

  it("拒绝 API、其他 profile、路径穿越和非法编码作为静态资源", () => {
    expect(resolveWorkspaceShellAsset(`${shellUrl}api/auth/session`, profileId, publicRoot)).toBeNull();
    expect(resolveWorkspaceShellAsset("app://workspace-22222222-2222-4222-8222-222222222222/app.js", profileId, publicRoot)).toBeNull();
    expect(resolveWorkspaceShellAsset(`${shellUrl}%2e%2e%2fsecret`, profileId, publicRoot)).toBeNull();
    expect(resolveWorkspaceShellAsset(`${shellUrl}%00secret`, profileId, publicRoot)).toBeNull();
    expect(resolveWorkspaceShellAsset(`${shellUrl}%E0%A4%A`, profileId, publicRoot)).toBeNull();
  });

  it("在线 API 只转发到精确 Server origin 并清除浏览器凭据", async () => {
    let handler: ((request: Request) => Response | Promise<Response>) | null = null;
    const fetchImpl = vi.fn(async () => Response.json({ data: { status: "ok" } }, {
      headers: { "Content-Encoding": "br", "Content-Length": "13", "Set-Cookie": "test=ignored" }
    }));
    const unhandle = vi.fn();
    const electronSession = {
      fetch: fetchImpl,
      protocol: {
        handle: vi.fn((_scheme: string, registered: typeof handler) => { handler = registered; }),
        unhandle
      }
    } as unknown as Session;
    const dispose = registerBundledWorkspaceShell(electronSession, profile, publicRoot, "online");
    expect(handler).not.toBeNull();
    const response = await handler!(new Request(`${shellUrl}api/health`, {
      headers: { Cookie: "browser=forbidden", Origin: shellUrl, "Accept-Encoding": "identity" }
    }));
    expect(await response.json()).toEqual({ data: { status: "ok" } });
    expect(response.headers.get("content-encoding")).toBeNull();
    expect(response.headers.get("content-length")).toBeNull();
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(fetchImpl).toHaveBeenCalledOnce();
    const [target, init] = fetchImpl.mock.calls[0];
    expect(target).toBe("https://server.example/api/health");
    expect(new Headers(init?.headers).get("Cookie")).toBeNull();
    expect(new Headers(init?.headers).get("Accept-Encoding")).toBeNull();
    expect(new Headers(init?.headers).get("Origin")).toBe("https://server.example");
    expect(init).toMatchObject({ method: "GET", redirect: "manual", bypassCustomProtocolHandlers: true });
    dispose();
    expect(unhandle).toHaveBeenCalledWith("app");
  });

  it("仅在配置次数的远端传输失败后通知离线，成功响应会恢复在线状态", async () => {
    let handler: ((request: Request) => Response | Promise<Response>) | null = null;
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
    const onRemoteServerNetworkStatus = vi.fn();
    const electronSession = {
      fetch: fetchImpl,
      protocol: {
        handle: vi.fn((_scheme: string, registered: typeof handler) => { handler = registered; }),
        unhandle: vi.fn()
      }
    } as unknown as Session;
    registerBundledWorkspaceShell(electronSession, profile, publicRoot, "online", null, null, onRemoteServerNetworkStatus, 2);

    for (let attempt = 0; attempt < 2; attempt += 1) {
      expect((await handler!(new Request(`${shellUrl}api/health`))).status).toBe(502);
    }
    expect(onRemoteServerNetworkStatus).toHaveBeenCalledTimes(1);
    expect(onRemoteServerNetworkStatus).toHaveBeenLastCalledWith(false);

    fetchImpl.mockResolvedValueOnce(Response.json({ data: { status: "ok" } }));
    expect((await handler!(new Request(`${shellUrl}api/health`))).status).toBe(200);
    expect(onRemoteServerNetworkStatus).toHaveBeenCalledTimes(2);
    expect(onRemoteServerNetworkStatus).toHaveBeenLastCalledWith(true);
  });

  it("HTTP 响应表明 Server 可达，不会计入网络不可达次数", async () => {
    let handler: ((request: Request) => Response | Promise<Response>) | null = null;
    const fetchImpl = vi.fn(async () => new Response("unavailable", { status: 503 }));
    const onRemoteServerNetworkStatus = vi.fn();
    const electronSession = {
      fetch: fetchImpl,
      protocol: {
        handle: vi.fn((_scheme: string, registered: typeof handler) => { handler = registered; }),
        unhandle: vi.fn()
      }
    } as unknown as Session;
    registerBundledWorkspaceShell(electronSession, profile, publicRoot, "online", null, null, onRemoteServerNetworkStatus);

    for (let attempt = 0; attempt < REMOTE_SERVER_UNREACHABLE_FAILURE_THRESHOLD; attempt += 1) {
      expect((await handler!(new Request(`${shellUrl}api/health`))).status).toBe(503);
    }
    expect(onRemoteServerNetworkStatus).not.toHaveBeenCalled();
  });

  it("离线模式不向 Server 转发 API", async () => {
    let handler: ((request: Request) => Response | Promise<Response>) | null = null;
    const fetchImpl = vi.fn();
    const electronSession = {
      fetch: fetchImpl,
      protocol: {
        handle: vi.fn((_scheme: string, registered: typeof handler) => { handler = registered; }),
        unhandle: vi.fn()
      }
    } as unknown as Session;
    registerBundledWorkspaceShell(electronSession, profile, publicRoot, "offline");
    const response = await handler!(new Request(`${shellUrl}api/health`));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: { code: "DESKTOP_OFFLINE", message: "当前处于离线状态" } });
    expect(fetchImpl).not.toHaveBeenCalled();
    const session = await handler!(new Request(`${shellUrl}api/auth/session`));
    expect(session.status).toBe(503);
    expect((await session.json()).error?.code).toBe("DESKTOP_OFFLINE");
  });

  it("仅在确认后缓存作品图片，封面和当前登录用户头像自动缓存", async () => {
    let handler: ((request: Request) => Response | Promise<Response>) | null = null;
    const cachedResponse = vi.fn(async () => null);
    const cachePath = vi.fn(async () => ({ response: new Response("cached", { status: 200 }), downloaded: true }));
    const mediaCache = { cachedResponse, cachePath };
    const electronSession = {
      fetch: vi.fn(),
      protocol: {
        handle: vi.fn((_scheme: string, registered: typeof handler) => { handler = registered; }),
        unhandle: vi.fn()
      }
    } as unknown as Session;
    registerBundledWorkspaceShell(electronSession, profile, publicRoot, "online", mediaCache as never, "22222222-2222-4222-8222-222222222222");

    await handler!(new Request(`${shellUrl}api/works/work_1/cover?v=1`));
    await handler!(new Request(`${shellUrl}api/user-avatars/22222222-2222-4222-8222-222222222222?v=1`));
    await handler!(new Request(`${shellUrl}api/attachments/attachment_1/content`, {
      headers: { [REMOTE_MEDIA_DOWNLOAD_HEADER]: "1" }
    }));

    expect(cachePath).toHaveBeenCalledTimes(3);
    expect(cachePath).toHaveBeenNthCalledWith(1, electronSession, profile, "/api/works/work_1/cover?v=1");
    expect(cachePath).toHaveBeenNthCalledWith(2, electronSession, profile, "/api/user-avatars/22222222-2222-4222-8222-222222222222?v=1");
    expect(cachePath).toHaveBeenNthCalledWith(3, electronSession, profile, "/api/attachments/attachment_1/content");
  });
});

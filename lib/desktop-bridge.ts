export type DesktopSignInMode = "login" | "signup";

export type DesktopSignInResult =
  | { ok: true; action: "opened" | "copied"; url: string; expiresInSeconds: number }
  | { ok: false; message: string };

export type TenvikDesktopBridge = {
  startNativeLogin?: (
    mode?: DesktopSignInMode,
    selectAccount?: boolean,
  ) => Promise<DesktopSignInResult | undefined>;
  copyNativeLoginLink?: (
    mode?: DesktopSignInMode,
    selectAccount?: boolean,
  ) => Promise<DesktopSignInResult | undefined>;
  cancelNativeLogin?: () => Promise<unknown>;
  onNativeLoginError?: (callback: (message: string) => void) => () => void;
  getSiteRuntimeStatus?: () => Promise<{
    state: "running";
    configured: boolean;
    routerCount: number;
    managementEnrolled: boolean;
    cloudBaseUrl: string;
    pollIntervalSeconds: number;
  } | null>;
};

declare global {
  interface Window {
    tenvikDesktop?: TenvikDesktopBridge;
  }
}

import { useState, useCallback } from "react";

declare global {
  interface Window {
    WeilWallet?: {
      request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
    };
  }
}

export function useWallet() {
  const [address, setAddress] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);

  const isExtensionInstalled = typeof window !== "undefined" && !!window.WeilWallet;

  const connect = useCallback(async () => {
    if (!window.WeilWallet) return;
    setConnecting(true);
    try {
      const accounts = (await window.WeilWallet.request({
        method: "weil_requestAccounts",
      })) as string[];
      if (accounts.length > 0) {
        setAddress(accounts[0]);
      }
    } catch {
      // User rejected
    } finally {
      setConnecting(false);
    }
  }, []);

  const disconnect = useCallback(async () => {
    if (!window.WeilWallet) return;
    try {
      await window.WeilWallet.request({ method: "wallet_disconnect" });
    } catch {
      // ignore
    }
    setAddress(null);
  }, []);

  return {
    address,
    connecting,
    isExtensionInstalled,
    isConnected: !!address,
    connect,
    disconnect,
  };
}

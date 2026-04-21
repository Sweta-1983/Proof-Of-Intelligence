import { Wallet, Wifi, WifiOff, Sun, Moon } from "lucide-react";

interface HeaderProps {
  title: string;
  walletAddress: string | null;
  isConnected: boolean;
  isExtensionInstalled: boolean;
  connecting: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
  networkLive: boolean;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  currentModel: string;
  onModelSwitch: (model: string) => void;
}

export function Header({
  title,
  walletAddress,
  isConnected,
  isExtensionInstalled,
  connecting,
  onConnect,
  onDisconnect,
  networkLive,
  theme,
  onToggleTheme,
  currentModel,
  onModelSwitch,
}: HeaderProps) {
  const truncatedAddr = walletAddress
    ? `${walletAddress.slice(0, 8)}...${walletAddress.slice(-4)}`
    : null;

  return (
    <header className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
      <h1 className="text-lg font-semibold text-slate-100">{title}</h1>

      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2 text-xs">
          {networkLive ? (
            <>
              <Wifi className="w-3.5 h-3.5 text-green-400" />
              <span className="text-green-400">WeilChain</span>
            </>
          ) : (
            <>
              <WifiOff className="w-3.5 h-3.5 text-slate-500" />
              <span className="text-slate-500">Mock Mode</span>
            </>
          )}
        </div>

        <select
          value={currentModel}
          onChange={(e) => onModelSwitch(e.target.value)}
          className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-300 focus:outline-none focus:border-blue-500"
        >
          <option value="llama3.1:8b">llama3.1:8b</option>
          <option value="qwen2.5:1.5b">qwen2.5:1.5b</option>
        </select>

        <button
          onClick={onToggleTheme}
          className="p-2 rounded-lg bg-slate-800/50 border border-slate-700/50 hover:border-slate-600 transition-all hover:scale-105"
          title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
        >
          {theme === "dark" ? (
            <Sun className="w-4 h-4 text-yellow-400" />
          ) : (
            <Moon className="w-4 h-4 text-blue-400" />
          )}
        </button>

        {isConnected ? (
          <button
            onClick={onDisconnect}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-sm hover:border-slate-600 transition-colors"
          >
            <Wallet className="w-3.5 h-3.5 text-purple-400" />
            <span className="font-mono text-xs text-slate-300">{truncatedAddr}</span>
          </button>
        ) : isExtensionInstalled ? (
          <button
            onClick={onConnect}
            disabled={connecting}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-medium transition-colors disabled:opacity-50"
          >
            <Wallet className="w-3.5 h-3.5" />
            {connecting ? "Connecting..." : "Connect WAuth"}
          </button>
        ) : (
          <a
            href="https://chromewebstore.google.com/detail/wauth/nmdlcegenjnehamofkaaifhgjibdpdag"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-sm text-slate-400 hover:text-slate-300 transition-colors"
          >
            <Wallet className="w-3.5 h-3.5" />
            Install WAuth
          </a>
        )}
      </div>
    </header>
  );
}

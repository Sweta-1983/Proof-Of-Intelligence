import { useState } from "react";
import { Copy, Check } from "lucide-react";

interface CopyHashProps {
  hash: string;
  chars?: number;
}

export function CopyHash({ hash, chars = 8 }: CopyHashProps) {
  const [copied, setCopied] = useState(false);

  const truncated = hash.length > chars * 2
    ? `${hash.slice(0, chars)}...${hash.slice(-chars)}`
    : hash;

  const copy = async () => {
    await navigator.clipboard.writeText(hash);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <button
      onClick={copy}
      className="inline-flex items-center gap-1.5 font-mono text-sm text-slate-300 hover:text-blue-400 transition-colors"
      title={hash}
    >
      {truncated}
      {copied ? (
        <Check className="w-3.5 h-3.5 text-green-400" />
      ) : (
        <Copy className="w-3.5 h-3.5 text-slate-500" />
      )}
    </button>
  );
}
